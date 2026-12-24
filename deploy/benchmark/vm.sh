#!/usr/bin/env bash
# CI only: a fresh Ubuntu server with 2 GB memory and $1 CPUs in a virtual machine, installed with the commands of README.md,
# then measured under load. Usage: vm.sh CPUS BRANCH
set -euo pipefail
cpus="$1" branch="$2"
cd "$(dirname "$0")"
work="$(mktemp -d)"
image=ubuntu-24.04-server-cloudimg-amd64.img
url=https://cloud-images.ubuntu.com/releases/noble/release

curl -fsS --retry 3 -o "$work/$image" "$url/$image"
curl -fsS --retry 3 "$url/SHA256SUMS" | grep " \*$image\$" | (cd "$work" && sha256sum -c -)
qemu-img create -q -f qcow2 -F qcow2 -b "$work/$image" "$work/disk.img" 20G
ssh-keygen -q -t ed25519 -N '' -f "$work/ssh"      # opens the machine
ssh-keygen -q -t ed25519 -N '' -f "$work/satty"    # plays Satty
printf '#cloud-config\ndisable_root: false\nssh_authorized_keys: ["%s"]\n' "$(cat "$work/ssh.pub")" >"$work/user-data"
cloud-localds "$work/seed.img" "$work/user-data"
sudo qemu-system-x86_64 -enable-kvm -cpu host -smp "$cpus" -m 2048 -display none -daemonize \
  -drive "file=$work/disk.img,if=virtio" -drive "file=$work/seed.img,format=raw,if=virtio" \
  -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2222-:22,hostfwd=tcp:127.0.0.1:443-:443

cat >"$work/ssh_config" <<EOF
Host vm
  HostName 127.0.0.1
  Port 2222
  User root
  IdentityFile $work/ssh
  StrictHostKeyChecking no
  UserKnownHostsFile /dev/null
  LogLevel ERROR
EOF
vm() { ssh -F "$work/ssh_config" vm "$@"; }
for _ in $(seq 60); do vm true 2>/dev/null && break; sleep 2; done
vm 'cloud-init status --wait >/dev/null; . /etc/os-release; echo "$PRETTY_NAME, $(nproc) CPU"; free -m'

# Twice a second: time, memory that is really in use, swap in use, CPU ticks (busy, all).
vm 'cat >/root/sample.awk; nohup awk -f /root/sample.awk >/root/samples.tsv 2>/dev/null </dev/null &' <<'EOF'
BEGIN {
  while (1) {
    while ((getline line < "/proc/meminfo") > 0) { split(line, f, /[: ]+/); m[f[1]] = f[2] } close("/proc/meminfo")
    getline line < "/proc/stat"; close("/proc/stat"); split(line, c, / +/)
    getline up < "/proc/uptime"; close("/proc/uptime"); split(up, u, " ")
    all = 0; for (i = 2; i <= 9; i++) all += c[i]
    printf "%.2f\t%d\t%d\t%d\t%d\n", u[1], (m["MemTotal"] - m["MemAvailable"]) / 1024, (m["SwapTotal"] - m["SwapFree"]) / 1024, all - c[5] - c[6], all
    fflush(); system("sleep 0.5")
  }
}
EOF

step() { sed -n "/^## $1\\./,/^## $(($1 + 1))\\./p" ../README.md | sed -n '/^```bash$/,/^```$/p' | grep -v '^```'; }
step 1 | sed 's/apt-get install/DEBIAN_FRONTEND=noninteractive apt-get install/' | vm 'bash -euo pipefail -s'
step 2 | sed "s|git clone|git clone -b $branch|; s|YOUR-ADDRESS|localhost|; s|'ssh-ed25519 ...'|'$(cat "$work/satty.pub")'|" >"$work/install"
grep -q "ssh-ed25519 AAAA" "$work/install"
vm 'df -m --output=used / | tail -1 >/root/disk_before; cut -d" " -f1 /proc/uptime >/root/install_start'
vm 'bash -euo pipefail -s' <"$work/install" | sed 's/Password: .*/Password: (hidden)/'
vm 'cut -d" " -f1 /proc/uptime >/root/install_end'

# What Satty does with the file he receives.
vm 'cat /opt/routewise/deploy/handover.age' | age -d -i "$work/satty" >"$work/handover"
SSH_CONFIG="$work/ssh_config" python3 measure.py "$(sed -n 's/^Password: //p' "$work/handover")" | tee "result-$cpus-cpu.md"

boot() { vm 'cat /proc/sys/kernel/random/boot_id' 2>/dev/null; }
before="$(boot)"; start=$SECONDS
vm reboot || true
until now="$(boot)" && [ "$now" != "$before" ] && curl -fsSk --max-time 3 -o /dev/null https://localhost/api/health 2>/dev/null; do
  [ $((SECONDS - start)) -lt 180 ] || { echo "the site did not come back after a restart"; exit 1; }
  sleep 1
done
echo "- After a restart of the server the site was back by itself in $((SECONDS - start)) seconds." | tee -a "result-$cpus-cpu.md"
vm 'swapon --noheadings --show=SIZE | grep -q 2G'

# Benchmark on a 2 GB server

Measured on 24 December 2026. **RouteWise fits on a server with 2 GB memory and 1 processor.** At the largest size the app allows, the whole server used 1.16 GB at most; the limit was 1.6 GB. Nothing was killed and nothing restarted.

**How:** GitHub starts a fresh Ubuntu 24.04 machine with exactly 2 GB, installs RouteWise with the commands of [deploy/README.md](../../../deploy/README.md), and uses it over https like office and riders do. Orders are made up, distances come from the real Delhi map. The numbers include everything on the server: system, Docker, database, app and Caddy. It runs again on every pull request that changes planning or hosting.

## Result
| | 1 processor | 2 processors |
|---|---|---|
| **20 orders, 2 riders** (pilot size): tap to finished plan | **1.8 s** | **1.8 s** |
| Peak memory | 768 MB | 781 MB |
| **80 orders, 8 riders** (the app's limit): tap to finished plan | **16 s** | **16 s** |
| Peak memory | 1,142 MB | 1,156 MB |
| Processor use while planning | 98% | 57% |
| Swap used while planning | 0 | 0 |
| Memory when idle: fresh / after all plans | 646 / 822 MB | 687 / 842 MB |
| Building an update while the site runs: peak memory / swap | 1,110 / 25 MB | 1,148 / 21 MB |
| Killed for lack of memory / restarts | 0 / 0 | 0 / 0 |
| Disk used by RouteWise | 1.8 GB | 1.8 GB |
| Server restarted: site back by itself after ³ | 22 s | 20 s |

Times are for Equal, the default. Smart takes 1.4 s and 13 to 14 s. ³ From the run after the final one.

**Riders and Live while a plan with 80 orders is made.** Two riders changed statuses and the office watched Live, about 13 requests a second in total, far more than in a real round. No request failed.

| Answer time: usual / slowest | 1 processor | 2 processors |
|---|---|---|
| Rider changes a status | 52 / 322 ms | 73 / 175 ms |
| Rider opens the route | 36 / 124 ms | 54 / 102 ms |
| Live | 24 / 60 ms | 34 / 73 ms |

## What was changed to get there
| | Before | After |
|---|---|---|
| Plan for 80 orders, Equal ¹ | 33 to 35 s. The solver ran into its 30-second limit every time and stopped early | 22 to 26 s, finished |
| Plan for 80 orders, Smart ¹ | 33 to 34 s, stopped early | 16 to 18 s, finished |
| Rider changes a status during planning, 2 processors ¹ | 696 ms, slowest 1,361 ms | 87 ms, slowest 227 ms |
| Memory after planning | 1,100 to 1,150 MB | 800 to 840 MB |
| Building an update: peak memory / swap ² | 1,417 / 133 MB | 1,148 / 25 MB |
| Disk | 3.0 GB | 1.8 GB |

¹ Same type of processor before and after (AMD EPYC 7763). ² Highest of both machines.

1. **Road costs as a table in the solver.** It asked Python for every single road cost. Same costs, same search, same routes: compared stop by stop on this Mac for 20 and 80 orders, Equal and Smart.
2. **A check that lets other work through** while the solver runs. Without it, change 1 would freeze Live and all riders until the plan is finished. A test fails if it is removed.
3. **Shorter turns** between planning and web requests: 0.2 ms instead of 5 ms.
4. **Two memory settings** in `compose.yaml`: memory goes back to the server after a plan.
5. The build cache is deleted after each installation and update.

## Good to know
- **The cheapest server is enough.** A second processor does not make a plan faster; it only leaves more room for everything else.
- The old figure of 1.35 GB for planning alone was too high: that test also computed a table for 195 places, which the app never does.
- **A slower processor makes plans slower.** GitHub gives a different machine each time: 80 orders in Equal took between 10 and 26 seconds. On a processor a third slower than the slowest of these, 80 orders would reach the 30-second limit again. The plan is then still valid, but may be less good, and it carries a warning. The pilot's 10 to 20 orders are far from that.
- 2 GB swap is part of the installation as a reserve. Planning did not use it.
- Not measured: ARM processors, a server that runs other programs too, many hours of use.

**Runs:** [before](https://github.com/satyamnirala187/RouteWise/actions/runs/51636534107) · [changes 1 to 3, same processor](https://github.com/satyamnirala187/RouteWise/actions/runs/51637846954) · [final](https://github.com/satyamnirala187/RouteWise/actions/runs/51641010020) · [restart](https://github.com/satyamnirala187/RouteWise/actions/runs/51642256424)

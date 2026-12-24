import openpyxl, sys
wb = openpyxl.load_workbook("audit/audit-orders.xlsx"); ws = wb.active
for row in ws.iter_rows(min_row=2):
    if row[0].value == "Audit Customer 10":
        row[3].value = "https://www.google.com/maps?q=28.6912,77.2091"
    if row[0].value == "Audit Customer 11":
        row[2].value = "0000002 0011"
wb.save("audit/audit-orders-fixed.xlsx"); print("ok")

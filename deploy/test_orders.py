"""Prints an Excel file with made-up orders at public places around DU North Campus:  python test_orders.py 8 > test-orders.xlsx"""
import io
import sys

import openpyxl

# A regular grid, without the three points that have no usable road close by.
PLACES = [(round(28.676 + 0.028 * i / 9, 6), round(77.196 + 0.030 * j / 9, 6)) for i in range(10) for j in range(10)
          if i * 10 + j not in (36, 73, 92)]


def workbook(n: int) -> bytes:
    book = openpyxl.Workbook()
    book.active.append(["Name", "Product", "Contact", "Location", "Delivery Instructions", "Quantity", "Place"])
    for k in range(n):
        lat, lng = PLACES[k * len(PLACES) // n]
        book.active.append([f"Test Customer {k + 1}", f"Test parcel {k + 1}", f"{k + 1:010}", f"https://www.google.com/maps?q={lat},{lng}", None, 1, "A"])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


if __name__ == "__main__":
    sys.stdout.buffer.write(workbook(int(sys.argv[1])))

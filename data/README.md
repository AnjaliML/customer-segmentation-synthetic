# Synthetic order lines

`synthetic_orders.csv` is generated entirely by [the repository’s generator](../scripts/generate_synthetic.py) using seed 763 and a fixed calendar year. It reads no external inputs.

| Column | Meaning |
| --- | --- |
| Customer ID | Invented customer key, shared across their orders |
| Order ID | Invented order key, shared by all lines in an order |
| Line ID | Unique invented order-line key |
| Order_Date | Order date (ISO 8601, 2025) |
| Total Revenue | Fictional gross revenue for the line, in USD |
| Unit Cost | Fictional unit cost, in USD |
| Customer_BirthDate | Invented birth date, constant per customer |
| Quantity | Number of units on this line |

Each row represents one order line. Do not use row count as order frequency. Profiles and outcomes describe the generator and the fitted model, not a real retailer. Age is included to illustrate feature design; using it in a real outreach policy would require separate review.

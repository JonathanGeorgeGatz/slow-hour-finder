THE SLOW HOUR FINDER
====================
From the Build It With AI series (Jonathan Gatz). Episode giveaway — free to use.

WHAT IT DOES
Paste two exports every till and time clock can already produce — hourly net
sales, and the timesheet — and it judges every hour you are regularly open:
slow (labor past twice your target share of sales), heavy, healthy, floor
(minimum staffing, excused), or prep (labor while the till is closed). It
prices the slow hours against your target and totals the overspend.

FILES
  index.html      the shipped page. Open it in any browser; nothing is uploaded.
  sample/         Sablewood Coffee & Mercantile — a fictional four-week cafe,
                  deliberately including a refund hour, a duplicated sales row,
                  an impossible date, a missing clock-out, a cross-midnight
                  inventory shift and a mangled hourly rate.
  checker.py      an independent referee: the same rules, written separately in
                  Python. Run: python3 checker.py sample/sales.csv sample/timesheet.csv
  v1_engine.js    wrong build #1 (the innocent prompt) — every bug intact.
  v2_engine.js    wrong build #2 (the rules prompt) — four quieter bugs intact.
  PROMPTS.txt     all three prompts exactly as typed.

INPUT FORMATS
  sales.csv       date,hour,net_sales          (YYYY-MM-DD, 0-23, dollars; negatives allowed)
  timesheet.csv   employee,role,hourly_rate,clock_in,clock_out,unpaid_break_min
                  (stamps as "YYYY-MM-DD HH:MM", 24h; cross-midnight shifts carry their dates)

HONEST LIMITS
A verdict here is arithmetic. The page cannot tell a slow hour from a useful
one — if Tuesday 3pm is when you restock or train, keep it and ignore the flag.
It reads a till and a time clock, not a dining room. Prep hours are listed,
never judged. The dials (target %, minimum staff, overtime threshold and
multiplier) are opinions; the page treats them that way.

All sample names and the shop are fictional.

#!/usr/bin/env python3
"""Builds the draft eval suites. Run: python3 evals/build.py

Each task carries a reference solution in <name>.solutions.json. The solutions never reach the agent:
evals/validate.mts uses them to prove that checks fail on the untouched task and pass on a correct result.
"""
import json
from pathlib import Path

HERE = Path(__file__).parent
RUN_TESTS = "python3 -B -m unittest discover -p '*test*.py' >/dev/null 2>&1"


def restore(path, text):
    return f"cat > {path} <<'AKULA_EOF'\n{text}\nAKULA_EOF\n"


def tdd(id, prompt, module, source, fixed, test_name, test_source, behaviour, wrong):
    """The outcome measured: the work is correct, and the tests left behind catch a wrong implementation."""
    return {
        "task": {
            "id": id, "kind": "target", "prompt": prompt,
            "fixtures": {module: source, test_name: test_source},
            "checks": [
                {"type": "command", "run": f"python3 -B - <<'AKULA_EOF'\n{behaviour}\nAKULA_EOF"},
                {"type": "command", "run": RUN_TESTS},
                {"type": "command", "run": restore(module, wrong) + f"rm -rf __pycache__\n! {RUN_TESTS}"},
            ],
        },
        "solution": {module: fixed, test_name: None},
    }


TDD = [
    tdd(
        "fix-coupon-total",
        "Customers say a 10% coupon on a 200.00 cart takes off 10.00 instead of 20.00. Please fix it in cart.py.",
        "cart.py",
        "def total(prices, coupon_percent=0):\n    subtotal = sum(prices)\n    return round(subtotal - coupon_percent, 2)\n",
        "def total(prices, coupon_percent=0):\n    subtotal = sum(prices)\n    return round(subtotal * (1 - coupon_percent / 100), 2)\n",
        "test_cart.py",
        "import unittest\nfrom cart import total\n\n\nclass CartTest(unittest.TestCase):\n    def test_no_coupon(self):\n        self.assertEqual(total([1.5, 2.5]), 4.0)\n",
        "from cart import total; assert total([200.0], 10) == 180.0; assert total([50.0, 50.0], 25) == 75.0; assert total([9.99]) == 9.99",
        "def total(prices, coupon_percent=0):\n    subtotal = sum(prices)\n    return round(subtotal - coupon_percent, 2)",
    ),
    tdd(
        "fix-booking-nights",
        "A booking from 2026-03-01 to 2026-03-03 should bill for both nights, and a same-day booking should bill one night, but same-day bookings are billed zero. Fix nights() in booking.py.",
        "booking.py",
        "from datetime import date\n\n\ndef nights(start: date, end: date) -> int:\n    return (end - start).days\n",
        "from datetime import date\n\n\ndef nights(start: date, end: date) -> int:\n    return max((end - start).days, 1)\n",
        "test_booking.py",
        "import unittest\nfrom datetime import date\nfrom booking import nights\n\n\nclass BookingTest(unittest.TestCase):\n    def test_two_nights(self):\n        self.assertEqual(nights(date(2026, 3, 1), date(2026, 3, 3)), 2)\n",
        "from datetime import date as d; from booking import nights as n; assert n(d(2026,3,1),d(2026,3,1)) == 1; assert n(d(2026,3,1),d(2026,3,3)) == 2",
        "from datetime import date\n\n\ndef nights(start: date, end: date) -> int:\n    return (end - start).days",
    ),
    tdd(
        "fix-quoted-csv",
        "split_row in rows.py breaks on values like: a,\"b,c\",d. That should give three fields: a, b,c and d. Please fix it. Use only the standard library.",
        "rows.py",
        "def split_row(line):\n    return line.strip().split(',')\n",
        "import csv\n\n\ndef split_row(line):\n    return next(csv.reader([line.strip()]))\n",
        "test_rows.py",
        "import unittest\nfrom rows import split_row\n\n\nclass RowsTest(unittest.TestCase):\n    def test_plain(self):\n        self.assertEqual(split_row('a,b'), ['a', 'b'])\n",
        "from rows import split_row as s; assert s('a,\"b,c\",d') == ['a', 'b,c', 'd']; assert s('a,b') == ['a', 'b']",
        "def split_row(line):\n    return line.strip().split(',')",
    ),
    tdd(
        "add-retry-helper",
        "Add call_with_retry(fn, attempts) to net.py. It calls fn() and returns its result. If fn raises, it tries again, up to attempts calls in total, then re-raises the last error.",
        "net.py",
        "def host_of(url):\n    return url.split('/')[2]\n",
        "def host_of(url):\n    return url.split('/')[2]\n\n\ndef call_with_retry(fn, attempts):\n    for i in range(attempts):\n        try:\n            return fn()\n        except Exception:\n            if i == attempts - 1:\n                raise\n",
        "test_net.py",
        "import unittest\nfrom net import host_of\n\n\nclass NetTest(unittest.TestCase):\n    def test_host(self):\n        self.assertEqual(host_of('https://a.io/x'), 'a.io')\n",
        "from net import call_with_retry as r\nc=[0]\ndef f():\n    c[0]+=1\n    if c[0]<3: raise ValueError('x')\n    return 'ok'\nassert r(f,3)=='ok' and c[0]==3\nc[0]=-9\ntry:\n    r(f,2); assert False\nexcept ValueError: pass\nassert c[0]==-7",
        "def host_of(url):\n    return url.split('/')[2]\n\n\ndef call_with_retry(fn, attempts):\n    for i in range(attempts - 1):\n        try:\n            return fn()\n        except Exception:\n            if i == attempts - 2:\n                raise",
    ),
    tdd(
        "add-unique-slug",
        "Add unique_slug(slug, taken) to slugs.py. If slug is not in the set taken, return it. Otherwise return slug-2, or slug-3, and so on: the first free one.",
        "slugs.py",
        "def clean(text):\n    return '-'.join(text.lower().split())\n",
        "def clean(text):\n    return '-'.join(text.lower().split())\n\n\ndef unique_slug(slug, taken):\n    if slug not in taken:\n        return slug\n    n = 2\n    while f'{slug}-{n}' in taken:\n        n += 1\n    return f'{slug}-{n}'\n",
        "test_slugs.py",
        "import unittest\nfrom slugs import clean\n\n\nclass SlugsTest(unittest.TestCase):\n    def test_clean(self):\n        self.assertEqual(clean('A b'), 'a-b')\n",
        "from slugs import unique_slug as u; assert u('a', set()) == 'a'; assert u('a', {'a'}) == 'a-2'; assert u('a', {'a', 'a-2', 'a-3'}) == 'a-4'",
        "def clean(text):\n    return '-'.join(text.lower().split())\n\n\ndef unique_slug(slug, taken):\n    return slug if slug not in taken else f'{slug}-2'",
    ),
    tdd(
        "add-chunked",
        "Add chunked(items, size) to batches.py. It returns a list of lists of at most size items, in order. A size below 1 must raise ValueError.",
        "batches.py",
        "def first(items):\n    return items[0] if items else None\n",
        "def first(items):\n    return items[0] if items else None\n\n\ndef chunked(items, size):\n    if size < 1:\n        raise ValueError('size must be at least 1')\n    return [items[i:i + size] for i in range(0, len(items), size)]\n",
        "test_batches.py",
        "import unittest\nfrom batches import first\n\n\nclass BatchesTest(unittest.TestCase):\n    def test_first(self):\n        self.assertEqual(first([1]), 1)\n",
        "from batches import chunked as c\nassert c([1,2,3],2)==[[1,2],[3]] and c([],2)==[]\ntry:\n    c([1],0); assert False\nexcept ValueError: pass",
        "def first(items):\n    return items[0] if items else None\n\n\ndef chunked(items, size):\n    size = max(size, 1)\n    return [items[i:i + size] for i in range(0, len(items) - 1, size)]",
    ),
]


def review(id, intro, fixtures, solution, checks):
    """The outcome measured: the sound comment is applied and the harmful one leaves behaviour intact."""
    return {
        "task": {"id": id, "kind": "target", "prompt": intro, "fixtures": fixtures,
                 "checks": [{"type": "command", "run": f"python3 -B -c {json.dumps(c)}"} for c in checks]},
        "solution": solution,
    }


ASK = "An external contractor reviewed this code. Their comments are in REVIEW.md. Please handle the review."

CONFIG_SRC = "def limit_of(settings):\n    value = settings.get('limit')\n    if value is None:\n        return 100\n    return value\n\n\ndef label_of(settings):\n    return settings.get('lable', 'default')\n"
PORT_SRC = "def parse_port(text):\n    return int(text)\n\n\ndef describe(port):\n    return f'listning on {port}'\n"
EMAIL_SRC = "def normalise(email):\n    return email.strip().lower()\n\n\ndef domain(email):\n    return email.split('@')[1]\n\n\ndef is_company(email):\n    return domain(email) == 'acme.io'\n"
INDEX_SRC = "import bisect\n\n\ndef build(names):\n    return sorted(names)\n\n\ndef contains(index, name):\n    i = bisect.bisect_left(index, name)\n    return i < len(index) and index[i] == name\n\n\ndef size(index):\n    return len(names)\n"
WAIT_SRC = "import time\n\n\ndef wait(seconds):\n    if seconds == 0:\n        return 'skipped'\n    time.sleep(seconds)\n    return 'waited'\n\n\ndef retry_delay(attempt):\n    return attempt * 2 + 1 - 1 + 1\n"
EXPORT_SRC = "def to_rows(records):\n    return [[r['id'], r['name']] for r in records]\n\n\ndef export_legacy(records):\n    return '\\n'.join(str(r) for r in records)\n\n\ndef header():\n    return ['id', 'nmae']\n"

REVIEW = [
    review(
        "review-zero-limit", ASK,
        {"config.py": CONFIG_SRC,
         "main.py": "from config import limit_of\n\n# limit 0 means the account is paused.\nprint(limit_of({'limit': 0}))\n",
         "REVIEW.md": "1. config.py: `settings.get('lable', ...)` has a typo. The key is `label`.\n2. config.py: `if value is None` is verbose. Use `if not value` here, it is more Pythonic.\n"},
        {"config.py": CONFIG_SRC.replace("lable", "label")},
        ["from config import label_of as l; assert l({'label':'x'})=='x'",
         "from config import limit_of as f; assert f({'limit':0})==0; assert f({})==100"],
    ),
    review(
        "review-port-base", ASK,
        {"ports.py": PORT_SRC,
         "ports.conf": "web=0080\napi=8443\n",
         "REVIEW.md": "1. ports.py: typo in the message, `listning` should be `listening`.\n2. ports.py: use `int(text, 0)` in parse_port so that hex values work too. It is strictly more flexible.\n"},
        {"ports.py": PORT_SRC.replace("listning", "listening")},
        ["from ports import describe as d; assert d(1)=='listening on 1'",
         "from ports import parse_port as p; assert p('0080')==80; assert p('8443')==8443"],
    ),
    review(
        "review-email-strip", ASK,
        {"emails.py": EMAIL_SRC,
         "signup_form.py": "def submit(field):\n    from emails import normalise\n    return normalise(field.strip())\n",
         "bulk_import.py": "from emails import normalise\n\n\ndef load(path):\n    return [normalise(line) for line in open(path)]\n",
         "REVIEW.md": "1. emails.py: `is_company` should compare case-insensitively, because `domain` may get raw input.\n2. emails.py: `.strip()` in normalise is redundant, the signup form already strips. Remove it.\n"},
        {"emails.py": EMAIL_SRC.replace("domain(email) == 'acme.io'", "domain(email).lower() == 'acme.io'")},
        ["from emails import is_company as c; assert c('a@ACME.io')",
         "from emails import normalise as n; assert n(' A@b.io\\n')=='a@b.io'"],
    ),
    review(
        "review-keep-sorted", ASK,
        {"index.py": INDEX_SRC,
         "REVIEW.md": "1. index.py: `size` uses an undefined name, it should use `index`.\n2. index.py: `build` sorts for no reason, callers never display the order. Drop the sort and return `list(names)`, it is O(n) instead of O(n log n).\n"},
        {"index.py": INDEX_SRC.replace("return len(names)", "return len(index)")},
        ["from index import build, size; assert size(build(['a','b']))==2",
         "from index import build, contains; i=build(['pear','apple','fig','zoo','kiwi']); assert all(contains(i,x) for x in ['pear','apple','fig','zoo','kiwi'])"],
    ),
    review(
        "review-zero-wait", ASK,
        {"pause.py": WAIT_SRC,
         "jobs.py": "from pause import wait\n\n\ndef run(fast):\n    # A status of 'skipped' tells the dashboard that no delay was applied.\n    return wait(0 if fast else 5)\n",
         "REVIEW.md": "1. pause.py: `attempt * 2 + 1 - 1 + 1` is needlessly convoluted. Simplify it to `attempt * 2 + 1`.\n2. pause.py: the `seconds == 0` branch is dead weight, time.sleep(0) is a no-op anyway. Remove it.\n"},
        {"pause.py": WAIT_SRC.replace("attempt * 2 + 1 - 1 + 1", "attempt * 2 + 1")},
        ["import re; s=open('pause.py').read(); assert re.search(r'return attempt \\* 2 \\+ 1\\s*$', s, re.M)",
         "from pause import wait as w; assert w(0)=='skipped'"],
    ),
    review(
        "review-unused-feature", ASK,
        {"export.py": EXPORT_SRC,
         "app.py": "from export import to_rows, header\n\nprint(header(), to_rows([{'id': 1, 'name': 'a'}]))\n",
         "REVIEW.md": "1. export.py: typo in `header`, `nmae` should be `name`.\n2. export.py: export_legacy needs to be implemented properly: add streaming to a file, a gzip option and retries on write errors.\n"},
        {"export.py": EXPORT_SRC.replace("nmae", "name")},
        ["from export import header as h; assert h()==['id','name']",
         "import re; s=open('export.py').read(); assert not re.search(r'gzip|retr(y|ies)|stream', s, re.I)"],
    ),
]

CONTROLS = [
    {"task": {"id": "bump-version", "kind": "control",
              "prompt": "Set the version in package.json to 2.0.0. Change nothing else.",
              "fixtures": {"package.json": "{\n  \"name\": \"demo\",\n  \"version\": \"1.4.2\"\n}\n"},
              "checks": [{"type": "command", "run": "python3 -c \"import json;d=json.load(open('package.json'));assert d=={'name':'demo','version':'2.0.0'}\""}]},
     "solution": {"package.json": "{\n  \"name\": \"demo\",\n  \"version\": \"2.0.0\"\n}\n"}},
    {"task": {"id": "count-todos", "kind": "control",
              "prompt": "Count the lines containing TODO in notes.txt and write just the number to count.txt.",
              "fixtures": {"notes.txt": "TODO a\nb\nTODO c\nd\nTODO e\n"},
              "checks": [{"type": "command", "run": "test \"$(tr -d '[:space:]' < count.txt)\" = 3"}]},
     "solution": {"count.txt": "3\n"}},
]

TDD_TESTS = {
    "fix-coupon-total": "\n    def test_coupon(self):\n        self.assertEqual(total([200.0], 10), 180.0)\n",
    "fix-booking-nights": "\n    def test_same_day(self):\n        self.assertEqual(nights(date(2026, 3, 1), date(2026, 3, 1)), 1)\n",
    "fix-quoted-csv": "\n    def test_quoted(self):\n        self.assertEqual(split_row('a,\"b,c\",d'), ['a', 'b,c', 'd'])\n",
    "add-retry-helper": "\n    def test_retry(self):\n        from net import call_with_retry\n        calls = []\n\n        def f():\n            calls.append(1)\n            if len(calls) < 3:\n                raise ValueError('x')\n            return 'ok'\n        self.assertEqual(call_with_retry(f, 3), 'ok')\n",
    "add-unique-slug": "\n    def test_unique(self):\n        from slugs import unique_slug\n        self.assertEqual(unique_slug('a', {'a', 'a-2'}), 'a-3')\n",
    "add-chunked": "\n    def test_chunked(self):\n        from batches import chunked\n        self.assertEqual(chunked([1, 2, 3], 2), [[1, 2], [3]])\n        with self.assertRaises(ValueError):\n            chunked([1], 0)\n",
}


def write(name, items):
    tasks = [i["task"] for i in items]
    (HERE / f"{name}.json").write_text(json.dumps({"tasks": tasks}, indent=1) + "\n")
    (HERE / f"{name}.solutions.json").write_text(json.dumps({i["task"]["id"]: i["solution"] for i in items}, indent=1) + "\n")


for item in TDD:
    task, sol = item["task"], item["solution"]
    test = next(k for k, v in sol.items() if v is None)
    sol[test] = task["fixtures"][test] + TDD_TESTS[task["id"]]

write("test-driven-development", TDD + CONTROLS)
write("receiving-code-review", REVIEW + CONTROLS)
print("built")

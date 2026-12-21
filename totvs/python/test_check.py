import json
import unittest

from check import CASES, compare, legacy, migrated


class MigrationTests(unittest.TestCase):
    def setUp(self):
        self.cases = json.loads(CASES.read_text(encoding="utf8"))

    def test_references_and_responses(self):
        report = compare(self.cases)
        compare(self.cases, {"advpl": report, "tlpp": report})

    def test_missing_response(self):
        with self.assertRaises(ValueError):
            compare(self.cases, {"advpl": compare(self.cases), "tlpp": {}})

    def test_disagreement(self):
        report = compare(self.cases)
        for result in [{"status": "invalid"}, {"status": "ok", "expected": True}]:
            wrong = {**report, "minimum": result}
            with self.assertRaises(ValueError):
                compare(self.cases, {"advpl": report, "tlpp": wrong})

    def test_price_grid(self):
        for quantity in (1, 10, 27, 999999):
            for price in (1, 37500, 999999):
                for delta in (0, 1):
                    query = {
                        "qtd": str(quantity),
                        "unitario": str(price),
                        "total": str(quantity * price + delta),
                    }
                    self.assertEqual(legacy(query), migrated(query))
                    self.assertEqual(legacy(query)["status"], "mismatch" if delta else "ok")


if __name__ == "__main__":
    unittest.main()

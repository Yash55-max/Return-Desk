from __future__ import annotations
from pathlib import Path
import sys
import unittest
from unittest.mock import MagicMock, patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.models import CustomerRegisterPayload, RetailerRegisterPayload
from app.services.auth import (
    DuplicateEmailError,
    create_session_token,
    hash_password,
    register_customer,
    register_retailer,
    verify_password,
    verify_session_token,
)
from app.services.db import insert_customer_user, insert_retailer_user


class AuthRegistrationTests(unittest.TestCase):
    def _customer_payload(self, **overrides) -> CustomerRegisterPayload:
        base = {
            "name": "Aarav Mehta",
            "email": "Aarav.Mehta@Example.com",
            "password": "securepassword",
            "phone": "+91 98765 43210",
            "address": "42 MG Road, Apt 3B",
            "city": "Bengaluru",
            "state": "Karnataka",
            "pincode": "560038",
        }
        base.update(overrides)
        return CustomerRegisterPayload(**base)

    def _retailer_payload(self, **overrides) -> RetailerRegisterPayload:
        base = {
            "name": "Rohan Sharma",
            "email": "Rohan@ApexStore.in",
            "password": "retailpassword",
            "phone": "+91 98111 22233",
            "businessName": "Apex Electronics India",
            "title": "Operations Manager",
            "gstin": "29abcde1234f1z5",
            "storeAddress": "Plot 14, Industrial Estate, Phase II",
            "city": "Bengaluru",
            "state": "Karnataka",
            "pincode": "560058",
            "supportEmail": "Returns@ApexStore.in",
        }
        base.update(overrides)
        return RetailerRegisterPayload(**base)

    def test_password_hash_and_verify(self) -> None:
        hashed = hash_password("my-secret-pw")
        self.assertTrue(hashed.startswith("scrypt$"))
        self.assertTrue(verify_password("my-secret-pw", hashed))
        self.assertFalse(verify_password("wrong-pw", hashed))
        self.assertFalse(verify_password("my-secret-pw", "invalid-format"))

    def test_register_customer_success_and_session_roundtrip(self) -> None:
        fake_row = {
            "id": "usr-cust-101",
            "email": "aarav.mehta@example.com",
            "name": "Aarav Mehta",
            "role": "customer",
            "customer_id": "CUST-301",
            "phone": "+91 98765 43210",
            "address": "42 MG Road, Apt 3B",
            "city": "Bengaluru",
            "state": "Karnataka",
            "pincode": "560038",
        }
        with (
            patch("app.services.db.get_user_row_by_email", return_value=None),
            patch("app.services.db.insert_customer_user", return_value=fake_row) as mock_insert,
        ):
            user = register_customer(self._customer_payload())

        kwargs = mock_insert.call_args.kwargs
        self.assertEqual(kwargs["email"], "aarav.mehta@example.com")
        self.assertTrue(kwargs["password_hash"].startswith("scrypt$"))
        self.assertEqual(user.customerId, "CUST-301")
        self.assertEqual(user.phone, "+91 98765 43210")
        self.assertEqual(user.address, "42 MG Road, Apt 3B")
        self.assertEqual(user.city, "Bengaluru")
        self.assertEqual(user.state, "Karnataka")
        self.assertEqual(user.pincode, "560038")

        token = create_session_token(user)
        decoded = verify_session_token(token)
        self.assertIsNotNone(decoded)
        self.assertEqual(decoded.model_dump(), user.model_dump())

    def test_register_customer_duplicate_and_validation(self) -> None:
        with patch("app.services.db.get_user_row_by_email", return_value={"id": "existing"}):
            with self.assertRaises(DuplicateEmailError):
                register_customer(self._customer_payload())

        with self.assertRaises(ValueError):
            register_customer(self._customer_payload(email="not-an-email"))

        with self.assertRaises(ValueError):
            register_customer(self._customer_payload(name="   "))

    def test_register_retailer_success_and_validation(self) -> None:
        fake_row = {
            "id": "usr-ret-102",
            "email": "rohan@apexstore.in",
            "name": "Rohan Sharma",
            "role": "retailer",
            "title": "Operations Manager",
            "phone": "+91 98111 22233",
            "business_name": "Apex Electronics India",
            "gstin": "29ABCDE1234F1Z5",
            "store_address": "Plot 14, Industrial Estate, Phase II",
            "city": "Bengaluru",
            "state": "Karnataka",
            "pincode": "560058",
            "support_email": "returns@apexstore.in",
        }
        with (
            patch("app.services.db.get_user_row_by_email", return_value=None),
            patch("app.services.db.insert_retailer_user", return_value=fake_row) as mock_insert,
        ):
            user = register_retailer(self._retailer_payload())

        kwargs = mock_insert.call_args.kwargs
        self.assertEqual(kwargs["email"], "rohan@apexstore.in")
        self.assertEqual(kwargs["gstin"], "29ABCDE1234F1Z5")
        self.assertEqual(kwargs["support_email"], "returns@apexstore.in")
        self.assertEqual(user.businessName, "Apex Electronics India")
        self.assertEqual(user.gstin, "29ABCDE1234F1Z5")
        self.assertEqual(user.storeAddress, "Plot 14, Industrial Estate, Phase II")
        self.assertEqual(user.supportEmail, "returns@apexstore.in")

        with self.assertRaises(ValueError):
            register_retailer(self._retailer_payload(gstin="BADGSTIN"))

        with self.assertRaises(ValueError):
            register_retailer(self._retailer_payload(supportEmail="bad-support"))

        with self.assertRaises(ValueError):
            register_retailer(self._retailer_payload(businessName="   "))

        with patch("app.services.db.get_user_row_by_email", return_value={"id": "existing"}):
            with self.assertRaises(DuplicateEmailError):
                register_retailer(self._retailer_payload())

    def test_insert_customer_and_retailer_sequence_aliases(self) -> None:
        mock_cur = MagicMock()
        mock_cur.fetchone.side_effect = [
            {"cust_seq": 301, "user_seq": 101},
            {"id": "usr-cust-101", "customer_id": "CUST-301"},
        ]
        mock_conn = MagicMock()
        mock_conn.__enter__.return_value = mock_conn
        mock_conn.cursor.return_value.__enter__.return_value = mock_cur
        mock_pool = MagicMock()
        mock_pool.connection.return_value = mock_conn

        with patch("app.services.db._get_pool", return_value=mock_pool):
            row = insert_customer_user(
                email="a@example.com",
                password_hash="scrypt$00$00",
                name="Test User",
                phone="9876543210",
                address="123 Main St",
                city="Mumbai",
                state="Maharashtra",
                pincode="400001",
            )
        self.assertEqual(row["id"], "usr-cust-101")
        self.assertEqual(row["customer_id"], "CUST-301")

        mock_cur.fetchone.side_effect = [
            {"user_seq": 102},
            {"id": "usr-ret-102", "role": "retailer"},
        ]
        with patch("app.services.db._get_pool", return_value=mock_pool):
            ret_row = insert_retailer_user(
                email="r@example.com",
                password_hash="scrypt$00$00",
                name="Store Owner",
                phone="9876543210",
                business_name="Store",
                title="Owner",
                gstin=None,
                store_address="456 Market Rd",
                city="Delhi",
                state="Delhi",
                pincode="110001",
                support_email=None,
            )
        self.assertEqual(ret_row["id"], "usr-ret-102")


if __name__ == "__main__":
    unittest.main()

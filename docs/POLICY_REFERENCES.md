# Policy & Technical References

Authoritative references used to benchmark ReturnDesk's return eligibility engine, refund workflow, and dispute-management rules (India e-commerce context).

## 1. Amazon India

- [Amazon India – Returns Policy](https://www.amazon.in/gp/help/customer/display.html?nodeId=GKM69DUUYKQWKWX7)
- [Amazon Customer Service](https://www.amazon.in/gp/help/customer/display.html)
- [Amazon Your Orders](https://www.amazon.in/gp/your-account/order-history)
- [Amazon Seller Central – India](https://sellercentral.amazon.in/)

## 2. Flipkart

- [Flipkart – Product Returns Process](https://www.flipkart.com/pages/returnpolicy)
- [Flipkart Help Centre](https://www.flipkart.com/helpcentre)
- [Flipkart My Orders](https://www.flipkart.com/account/orders)
- [Flipkart Seller Hub](https://seller.flipkart.com/)

## 3. Indian Government – E-commerce Regulations

- [Consumer Protection (E-Commerce) Rules, 2020 – Official Government PDF](https://consumeraffairs.gov.in/public/upload/files/E%20commerce%20rules_1732703966.pdf)
- [Consumer Protection Act, 2019](https://www.indiacode.nic.in/)
- [Department of Consumer Affairs](https://consumeraffairs.gov.in/)
- [National Consumer Helpline](https://consumerhelpline.gov.in/)

## 4. Technical References

- [Razorpay Documentation – Refunds](https://razorpay.com/docs/payments/refunds/)
- [AWS Documentation](https://docs.aws.amazon.com/)
- [FastAPI Documentation](https://fastapi.tiangolo.com/)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/)

## How These Rules Drive Eligibility in ReturnDesk

| Rule Area | Source Basis | Implementation in `backend/app/agents/eligibility.py` |
| --- | --- | --- |
| Category return / replacement windows | Amazon India (typically 10 days) & Flipkart (typically 7 days) | Evaluated against `returnWindowDays`, with explicit comparison to `amazonWindowDays` and `flipkartWindowDays` plus a 3-day soft grace band. |
| Replacement-only & no change-of-mind for electronics / hygiene | Amazon India & Flipkart category policies | `allowChangeOfMind: false` and `resolutionMode: "replacement_only"` (refund only if replacement is out of stock) for phones, tablets, audio, and hygiene. |
| 48-hour damage / DOA reporting window | Flipkart damage & Open Box Delivery policy | For `damaged` claims, checks elapsed hours since delivery against `damageReportWindowHours` (48h). Claims after 48h (within the return window) route to manual review. |
| Authorized service-center verification | Amazon India & Flipkart brand electronics clauses | For `defective` / `warranty` claims on phones and tablets, triggers a soft check requiring service-center inspection / job sheet. |
| Device reset & account lock removal | Flipkart mobile & tablet return rules | Noted on serial/pre-handover check when `requiresDeviceReset` is true. |
| Statutory non-refusal for defective, damaged, or wrong items | Consumer Protection (E-Commerce) Rules, 2020 (Rule 6) | Marks `statutoryProtectionApplied = true` and prevents arbitrary out-of-window hard rejection when a defective/warranty item is still within its brand warranty. |
| Grievance redressal SLAs | Consumer Protection (E-Commerce) Rules, 2020 (Rule 4) | Attaches `grievanceAckHours: 48` and `grievanceResolveDays: 30` plus National Consumer Helpline reference to every eligibility result and decision brief. |

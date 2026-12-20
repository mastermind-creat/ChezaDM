# Chama Payments & Fund Handling Options

ChezaDM Chamas in this build are **strictly record-keeping rooms**. ChezaDM does **not** hold, pool, custody, auto-debit, or disburse member funds.

This document compares the three main models for future roadmap decisions.

---

## Option 1: Record-Only Ledger (Implemented in This Build)
- **How it works:** Members send money directly to each other or to the group's own external M-Pesa/bank account outside ChezaDM. The Treasurer records each confirmed contribution in the append-only, hash-chained ledger with an M-Pesa reference text or cash note. Payouts, expenses, and officer changes require approval from two other officials.
- **Pros:**
  - Zero custody risk or pooled-fund liability on ChezaDM.
  - Fastest to launch and operate reliably on lean infrastructure.
  - Transparent tamper-evident history with member disputes and printable statements.
- **Cons:**
  - Manual reconciliation of M-Pesa reference codes by the Treasurer.
  - No automated in-app disbursement.
- **Regulatory posture:** Software record-keeping tool only; ChezaDM does not operate a payment service or hold customer balances.

## Option 2: Member-to-Member M-Pesa Reference Matching
- **How it works:** Members pay directly to the group's registered Paybill/Till or treasurer phone number outside ChezaDM, and submit their M-Pesa confirmation reference. Future integrations with an authorized statement/receipt parser or Daraja read-only confirmation belonging directly to the chama's own account help auto-match references to ledger rows.
- **Pros:**
  - Dramatically reduces manual Treasurer typing and typos.
  - ChezaDM still never holds or commingles user funds.
- **Cons:**
  - Each chama must register and manage its own Paybill/Till credentials or consent flow.
  - Edge cases for reversed transactions, split payments, and wrong account numbers.
- **Regulatory posture:** Confirm scope with Kenyan legal counsel before handling any automated payment instructions or credential storage; funds stay strictly between members and their chosen mobile-money/bank provider.

## Option 3: Licensed Partner Collection & Disbursement
- **How it works:** ChezaDM integrates with a Central Bank of Kenya (CBK)-licensed Payment Service Provider (PSP), bank trustee account, or licensed SACCO/escrow partner that collects member contributions directly into ring-fenced trust accounts and executes payouts only upon verified dual-control authorization.
- **Pros:**
  - Seamless in-app collections, instant ledger reconciliation, and automated payout execution.
  - Commercial-grade auditability and dispute resolution supported by a regulated institution.
- **Cons:**
  - Significant KYC/AML onboarding, commercial fees, and contractual compliance requirements.
  - Longer engineering, security review, and legal approval timeline.
- **Regulatory posture (CRITICAL):** **Holding, pooling, safeguarding, or transmitting user funds in Kenya may require licensing as a Payment Service Provider (PSP) or trust/custodial authorization under the Central Bank of Kenya (CBK) National Payment System Act and regulations.** Do **not** launch pooled collections or hold Chama balances in ChezaDM accounts without obtaining formal legal advice and written regulatory/partner approval.

---

## Summary Recommendation
1. Operate **Option 1 (Record-Only)** in production and measure adoption, disputes, and Chama Plus upgrades.
2. Explore **Option 2 (Reference Matching)** only after demand validates the operational value.
3. Pursue **Option 3 (Licensed Partner)** strictly through a CBK-licensed bank/PSP holding all funds in ring-fenced accounts, following formal legal review.

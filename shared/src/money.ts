// A currency amount in homeowner text: "$450", "£1,200.50", "450 dollars".
// One source of truth for the api (moneyFlags), the web (the live warning on
// the publish box) and — as a hand-kept copy, since SQL can't import this —
// the money guard in publish_client_update
// (supabase/migrations/20261203103336_review.sql). Change one, change all.
export const CONTAINS_MONEY =
  /[$£€]\s?\d|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:dollars?|bucks|usd)\b/i;

# OANDA pricing setup

EdgePro uses OANDA v20 for authenticated live currency-pair quotes and for quote-to-account conversion when an open Forex trade is closed. Conversion requests use the midpoint of OANDA's bid and ask. The closing calculation stores the rate, provider, instrument path and quote timestamp with the trade. This feed does not place OANDA orders or connect a user's EdgePro account to their OANDA account.

## Set up OANDA access

1. Go to [OANDA's account registration page](https://www.oanda.com/) and select your country of residence. OANDA assigns an account division based on residence and may not accept applications in every country. The current region selector does not list the Democratic Republic of the Congo, so confirm eligibility with OANDA before spending time on the application.
2. If eligible, create a **v20 fxTrade Practice (demo)** account first. The v20 REST API is not available for every OANDA account division; OANDA says Global Markets and TMS Brokers S.A. accounts are exceptions.
3. Sign in to the OANDA HUB/Account Management Portal and open **Trading Tools → OANDA API** (or **My Account → My Services → Manage API Access**, depending on division).
4. Agree to the API license and generate a personal access token. Copy it at once and store it as a secret. Treat it like an account password. Demo and live accounts use separate tokens.
5. Find the full account ID under the account in the HUB. It is a dash-separated identifier. You can also obtain it from the authenticated `GET /v3/accounts` endpoint.
6. In the app's local `.env.local`, set these server-only values:

   ```dotenv
   OANDA_ENVIRONMENT=practice
   OANDA_API_TOKEN=put-your-practice-token-here
   OANDA_ACCOUNT_ID=your-dash-separated-practice-account-id
   ```

7. Restart the app. While signed in, request `/api/market-data/oanda?pair=EURUSD`; a successful response contains bid, ask, midpoint and the provider timestamp. Do not paste the token into the browser, a `NEXT_PUBLIC_` variable, source control, or chat.
8. For production, create/authorize a live v20 account, generate its separate token, use the corresponding account ID, and set `OANDA_ENVIRONMENT=live` in the hosting provider's encrypted environment settings. Keep practice credentials for development.

## Current integration scope

- `GET /api/market-data/oanda?pair=EURUSD` returns authenticated live bid/ask/midpoint data to signed-in users.
- Closing an open trade with an account currency outside the pair's base/quote currencies uses an OANDA midpoint conversion. Two-leg conversions route through USD when needed.
- If OANDA access or a required conversion quote is unavailable, the close operation returns an error and does not update the trade or account balance.
- The existing new-trade risk evaluator still blocks cross-currency conversions; those need a timestamped conversion at the stop reference and are not silently estimated from a current quote.
- Historical price import/backfill and live streaming are not included.

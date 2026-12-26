# ZuluKey voice connector

Lets your voice AI agent (Vapi, Retell, GoHighLevel and others) get a caller's details by text link instead of asking them
to spell them out. The caller taps the link, types their email, address or name on their phone and presses Send. Your agent
gets exactly what they typed, during the call.

It runs in **your own Cloudflare account**. The key that unlocks each caller's details is made from a secret that only your
copy of the connector has, so ZuluKey only ever holds locked details, and hands them over once.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/datapass/zulukey-voice-connector)

## Set up (about 5 minutes)

1. On your ZuluKey dashboard, open **Settings > Connect a voice agent**. It gives you two values:
   `ZULUKEY_API_KEY` and `ZULUKEY_LOCK_SECRET`. The lock secret is made in your browser and never sent to ZuluKey.
   Save both in your password manager: Cloudflare won't show them again.
2. Click **Deploy to Cloudflare** above, sign in (a free account is enough) and deploy.
3. Add the two values as secrets: in your Worker, **Settings > Runtime variables and secrets > Add variable**, type
   **Secret**, names `ZULUKEY_API_KEY` and `ZULUKEY_LOCK_SECRET`, then **Deploy**. Use that section, not the Build
   section's variables, which the running connector can't see. (If Cloudflare asks for the values while deploying,
   paste them there instead.) `https://<your connector>/health` then shows `"configured":true`.
4. Paste the connector's address (on the Worker's **Domains** tab, ending in `.workers.dev`) back into the dashboard.
   It checks the connector and shows the exact setup for your voice platform, including the connector token.

## Connect your voice platform

Every request to the connector needs the header `Authorization: Bearer <connector token>` (shown on the dashboard).

| Platform | What to add | Address |
|---|---|---|
| Vapi | An **MCP** tool, plus the **Send Text** tool to text the link | `https://<your connector>/mcp` |
| Retell | **MCP** tools, plus the **Send SMS** tool to text the link | `https://<your connector>/mcp` |
| GoHighLevel | Two **Custom Actions** (webhooks) | `/webhook/request` and `/webhook/details` |

Add this to your agent's prompt:

> When you need a detail that is easy to mishear, like an email address, street address, the spelling of a name or an order
> number, don't ask the caller to spell it. Use request_details, text them the link, ask them to tap it and press Send,
> then use get_details. Read the details back only if the caller asks.

### Tools

- `request_details(fields, purpose)` returns a link and a `request_id`. Text the link to the caller exactly as it is.
- `get_details(request_id, wait_seconds)` waits up to 25 seconds and returns the details once the caller has sent them.
- `cancel_request(request_id)` stops the link working.

The webhooks take the same arguments as JSON (top level, or inside `"args"` as Retell custom functions send them) and answer
with `{"ok", "message", ...}`. The `message` is written for the agent to read.

### Texting the link from the connector (optional)

If your platform can't send texts, add these Worker secrets in Cloudflare and the connector texts the link itself, from your
own Twilio number, when the agent passes `send_to` (the caller's US mobile number):
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`. Your Twilio number needs to be registered for business texting.

## What it does with data

- Keeps nothing between calls: the key for each request is rebuilt from your lock secret and a random value in the `request_id`.
- Sends nothing anywhere except to ZuluKey, and to Twilio only if you set it up.
- Request logs are turned off in `wrangler.jsonc`.
- If you change `ZULUKEY_LOCK_SECRET`, links already sent can no longer be unlocked. Make a new connector token on the dashboard.

ZuluKey refuses requests for card or bank numbers, passwords, one-time codes, Social Security or ID numbers, dates of birth
and health information. See the [Acceptable Use Policy](https://zulukey.com/aup).

## Develop

No dependencies to run. `npm test` runs the unit tests with Node.js 18 or later. `npx wrangler dev` runs it locally.

Questions: support@zulukey.com — ZuluKey Team

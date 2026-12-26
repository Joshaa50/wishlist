# Wishlist

A phone-friendly shopping wishlist: price drops, restock and size alerts, "wait it out" reminders, a monthly budget and discount codes.

- `docs/` is the website, served by GitHub Pages. Plain HTML, CSS and JavaScript, with no build step.
- `supabase/functions/wishlist/` is the backend: it stores the list, reads shop prices and sends phone notifications.
- `supabase/migrations/` sets up the database and the twice-daily price check.

The list itself is not in this repo. It lives in Supabase, and every request needs the list's private code, which is stored only as a hash.

## Working on it

- Run the site: `python3 -m http.server -d docs 8000`
- Run the tests: `npm test`
- Deploy the backend: `supabase functions deploy wishlist --no-verify-jwt`

## Prices

Prices come from the schema.org product data on each shop's page, in pounds only. Space NK, Oner Active and Gymshark work. Zara blocks automatic checks, so type those prices in. Shops that need another approach go in `parse.js`.

The price before a sale isn't in that data, so `originalPrice` reads it from each shop's own product data. When a shop shows none, the site uses the price the item was saved at. `boardFor` sorts items into boards by shop, then by name.

Discount codes are added separately to `wl_codes` with their source. They are never tested at checkout.

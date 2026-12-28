# Wishlist

A phone-friendly shopping wishlist: price drops, restock and size alerts, "wait it out" reminders, a monthly budget and discount codes.

- `docs/` is the website, served by GitHub Pages. Plain HTML, CSS and JavaScript, with no build step.
- `supabase/functions/wishlist/` is the backend: it stores the list, reads shop prices and sends phone notifications.
- `docs/gift.html` and `supabase/functions/wishlist-gift/` are the gift page: a separate page with its own code, where items can be marked as bought.
- `supabase/migrations/` sets up the database and the twice-daily price check.

The list itself is not in this repo. It lives in Supabase, and every request needs the list's private code, which is stored only as a hash.

## Working on it

- Run the site: `python3 -m http.server -d docs 8000`
- Run the tests: `npm test`
- Deploy the backend: `supabase functions deploy wishlist --no-verify-jwt`, and the same for `wishlist-gift`

## Gift marks stay private

Marks live in `wl_gifts`. The `wishlist` function must never read or return that table, and `wishlist-gift` must never write to `wl_items`, so the wishlist looks and behaves the same whether or not something is marked. `npm test` checks both.

## Sharing from a shop

On Android the installed site is in the Share menu through `share_target` in the manifest. iPhones don't support that, so a shortcut posts `{ code, link }` to the backend, which answers in plain text. The steps are in the app under Save something, and `docs/get.html` links to an iCloud copy of the shortcut, with the file as a fallback. If the shortcut changes, make a new iCloud link too.

`shortcut/Wishlist.plist` is that shortcut's source, with no code in it: it asks for the code when it is added. Phones only accept a signed copy, made on a Mac with `cp Wishlist.plist unsigned.shortcut && shortcuts sign --mode anyone --input unsigned.shortcut --output Wishlist.shortcut`.

## Outfits

`docs/outfits.js` is the outfit builder. Each item keeps the names of its outfits in `outfits`, so the backend needs nothing extra. Items with no price are named beside the total instead of counting as £0.

## Prices

Prices come from the schema.org product data on each shop's page, in pounds only. Space NK, Oner Active and Gymshark work. Zara blocks automatic checks, so type those prices in. Shops that need another approach go in `parse.js`.

The price before a sale isn't in that data, so `originalPrice` reads it from each shop's own product data. When a shop shows none, the site uses the price the item was saved at. `boardFor` sorts items into boards by shop, then by name.

Stock comes from the same places: `betterStock` uses a shop's own counts or per-size data when it has them, and 10 or fewer counts as low.

The stock line goes by the item's `size`; with none picked it names the sold-out sizes (`docs/sizes.js`). A size picked by hand (`sizeFrom: 'me'`) is never replaced. Otherwise an item takes the last one picked for the same kind of thing at the same shop (`'shop'`), then the one from My sizes (`'usual'`). Those picks are read from the saved items themselves, so there is no separate list of them.

Each item keeps its price changes in `history`. `docs/history.js` turns them into the chart and the "Is it a good price?" note, which won't judge a price until there are 14 days of checks.

Discount codes and shop sales are added separately to `wl_codes` with their source. A sale has an empty `code`. They are never tested at checkout. `docs/codes.js` shows them: a code goes on the card of every item from its shop, except on reduced items when its terms rule out sale items.

## Cheaper elsewhere

Works for brands that several shops sell. It needs a barcode on the item's own page, and skips a shop's own brand. `same` on an item holds the brand, barcode and size being priced.

**Update all prices** does this after the prices. The `others` action searches the web for each item once a week (`search.js` keeps only product pages at the UK shops in `SHOPS`), then reads each page itself, at most once an hour. `sameProduct` in `elsewhere.js` decides whether it is the same product: by barcode, or by brand, name and size when the page has no barcode. A page that can't be read or doesn't match never gets a price; `why` says which it was. Amazon's terms don't allow automatic price checks, so it only gets a link to its search.

The `codes` action searches for codes at the shops on the list, each at most every six hours, and keeps only codes a page spells out in full next to what they take off.

Searches use Tavily's keyless access, which is for light use. If it gets too busy, set a `TAVILY_API_KEY` secret on the function.

# Wishlist

A phone-friendly shopping wishlist: price drops, restock and size alerts, "wait it out" reminders, a monthly budget and discount codes.

- `docs/` is the website, served by GitHub Pages. Plain HTML, CSS and JavaScript, with no build step.
- `supabase/functions/wishlist/` is the backend: it stores the list, reads shop prices and sends phone notifications.
- `docs/gift.html` and `supabase/functions/wishlist-gift/` are the gift page: a separate page with its own code, where items can be marked as bought.
- `supabase/migrations/` sets up the database and the twice-daily price check.

The lists are not in this repo. They live in Supabase, and every request needs a signed-in phone or a private code. Passwords, tokens and codes are stored only as hashes.

## Working on it

- Run the site: `python3 -m http.server -d docs 8000`
- Run the tests: `npm test`
- Deploy the backend: `supabase functions deploy wishlist --no-verify-jwt`, and the same for `wishlist-gift`

## People

Anyone can sign up with a username and password. Each person in `wl_people` has a separate list, settings, phones and code marks.

- Passwords are kept as salted PBKDF2 (600,000 rounds). Signing in gives the phone a random token, kept as a hash in `wl_sessions`, which lasts until 180 days without use. Changing a password signs other phones out.
- An email is optional and only resets a forgotten password (`forgot`, `mailreset`). It is added under Account and saved once a code sent to it is typed in. Codes have six digits and last 15 minutes or five tries (`wl_mail`). They are codes and not links, because a link would open Safari instead of the Home Screen app. Emails go through the app's own Gmail address: the function's secrets `MAIL_USER` and `MAIL_PASS` (a Google app password). Without those, the app only offers the backup code. At most 20 are sent an hour.
- The phone makes a backup code at sign-up, which sets a new password (`reset`) and is what the iPhone shortcut sends. In the shortcut it can save things, never read or change the list.
- The first list (`owner`) also opens with its own private code, which somebody chose, so tries at it are limited (`wl_tries`). It can add a username and password as well.
- `wl_doors` counts tries at signing in and up. Ten wrong passwords close a username for 15 minutes, but never for phones already signed in. Sign-ups stop at 25 a day and 100 in all (`MAX_A_DAY`, `MAX_PEOPLE`), which keeps the price checks and database within the free plan.
- **Every query on `wl_items`, `wl_subs` and `wl_code_marks` must say whose rows it means.** `test/people.test.js` checks this, and the database refuses an item with no person.
- `wl_codes` is shared, but people only see codes for shops on their own list, so nobody learns where someone else shops. "Didn't work" and "Got it" go in `wl_code_marks`.
- Never deploy a backend from before `0006_people_live.sql`: it knows only one list. That migration also empties `access_hash`, so an old copy lets nobody in.
- To change the first list's code, set `code_hash` on the row with `id = 'first'` to the SHA-256 of the code in lower case, letters and digits only.

## Gift marks stay private

The gift page shows the first list and no other.

Marks live in `wl_gifts`. The `wishlist` function must never read or return that table, and `wishlist-gift` must never write to `wl_items`, so the wishlist looks and behaves the same whether or not something is marked. `npm test` checks both.

## Sharing from a shop

On Android the installed site is in the Share menu through `share_target` in the manifest. iPhones don't support that, so a shortcut posts `{ code, link }`, with the backup code or the first list's private code, to the backend, which answers in plain text. The steps are in the app under Save something, and `docs/get.html` links to an iCloud copy of the shortcut, with the file as a fallback. If the shortcut changes, make a new iCloud link too.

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

**Update all prices** does this after the prices. The `others` action searches the web for each item once a week (`search.js` keeps only product pages at the UK shops in `SHOPS`), then reads each page itself, at most once an hour. `sameProduct` in `elsewhere.js` decides whether it is the same product: by barcode, or by brand, name and size when the page has no barcode. A page that can't be read or doesn't match never gets a price; `why` says which it was. Amazon is left out because its terms don't allow automatic price checks.

The `codes` action searches for codes at the shops on the list, each at most every six hours, and keeps only codes a page spells out in full next to what they take off.

Searches use Tavily's keyless access, which is for light use. If it gets too busy, set a `TAVILY_API_KEY` secret on the function.

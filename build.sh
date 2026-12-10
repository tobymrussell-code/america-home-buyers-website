#!/bin/sh
set -eu

rm -rf dist
mkdir -p dist/assets/images dist/assets/logo dist/blog

cp ./*.html ./styles.css ./script.js ./chat.js ./lead-forms.js ./lead-validation.js ./robots.txt ./sitemap.xml ./llms.txt ./_headers ./_redirects ./6b72435b05797d0873018c1731b2686e.txt dist/
cp ./assets/logo/america-home-buyers-logo.png ./assets/logo/america-home-buyers-logo-large.png dist/assets/logo/
cp ./assets/images/*-clean.jpg ./assets/images/*-clean.webp dist/assets/images/

for directory in \
  cash-offer-calculator \
  as-is-selling-plan \
  cash-home-buyers-high-point-nc \
  can-i-leave-belongings-when-selling-house \
  can-i-sell-house-as-is-nc \
  how-fast-can-cash-buyer-close-nc \
  sell-a-house-that-needs-repairs-nc \
  sell-house-before-foreclosure-nc \
  sell-house-in-probate-nc \
  sell-house-with-liens-or-back-taxes-nc \
  sell-inherited-house-nc \
  sell-my-house-fast-asheboro-nc \
  sell-my-house-fast-kernersville-nc \
  sell-my-house-fast-lexington-nc \
  sell-my-house-fast-winston-salem-nc \
  sell-rental-property-with-tenants-nc \
  we-buy-houses-davidson-county-nc \
  we-buy-houses-wallburg-nc \
  we-buy-houses-welcome-nc \
  we-buy-houses-archdale-nc \
  we-buy-houses-greensboro-nc \
  we-buy-houses-thomasville-nc \
  sell-vacant-house-thomasville-nc \
  sell-inherited-house-from-out-of-state-nc \
  sell-house-tax-foreclosure-notice-davidson-county-nc \
  sell-mobile-home-with-land-nc \
  sell-house-with-failed-septic-davidson-county-nc \
  sell-house-with-unfinished-renovation-nc \
  sell-house-with-old-roof-nc \
  sell-house-with-foundation-problems-nc \
  sell-house-after-buyer-financing-fell-through-nc \
  sell-fire-damaged-house-nc-triad
do
  cp -R "$directory" dist/
done

cp -R blog/* dist/blog/

printf 'Production site built in dist/\n'

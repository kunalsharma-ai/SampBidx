# Company logos

Every client and vendor gets the logo of its own website. Nobody uploads a file, no AI is used and no logo service is asked: the API reads the company's website itself.

## Where the website comes from
1. The website of the company.
2. Otherwise the domain of a contact's business e-mail. Free mailboxes (Gmail, Outlook, Yahoo and others) and the e-mail domains of your own organisation are never used.
3. Otherwise only the name is known. `name.com` and the ending of the country are tried. When a page there carries exactly this name it is **proposed**; nothing is used until a person confirms it.

Shared pages such as LinkedIn or Facebook are not a company's website.

## When
`LogosService` looks every 20 seconds for companies without a logo, whether they were typed in, imported, sent by SampForce or approved from a form. Companies that exist when this version is installed are covered too. A company typed in by hand is looked at immediately. A changed website is read again. A website that does not answer is tried again after 1 hour, 1 day and 7 days; a page without a logo after 30 days, twice. `LOGO_FETCH=false` switches the job off; like all jobs it runs only where `BACKGROUND_JOBS` is not `false`.

## Which picture
In this order: schema.org logo, declared logo, logo in the page header, app icon, site icon, usual addresses such as `/logo.svg`. The preview picture (`og:image`) counts only when its address says "logo", because it is usually a photograph. Logos of customers, partners and awards are left out. Small pictures lose points. White logos get a dark ground so they can be read on paper. The result is drawn again as a PNG of at most 480 x 160; the original file is never stored.

## What people decide wins
An uploaded logo is never replaced. A removed logo is not fetched again until somebody presses "Fetch from the website".

## Safety
Only http and https on the usual ports, public addresses only, checked at the moment of the connection and again for every redirect (at most 4). Limits: 30 seconds per website, 8 seconds per request, 3 MB per page, 4 MB per picture, 8 pictures. `robots.txt` is followed. Nothing on a page is run. The server needs outgoing web access.

## In the code
`packages/core/src/companyLogos.ts`, `apps/api/src/logos`, `fetchPublic` in `apps/api/src/onboarding/safe-fetch.ts`, `apps/web/components/features/logos`. `CompanyMark` and `CompanyName` show a logo beside any company name. Table `CompanyLogo`, migration `20261228150000_company_logos`.

Rollback: `DROP TABLE "CompanyLogo";` Logos already fetched stay in `Company.logoUrl`.

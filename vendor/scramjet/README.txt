Third-party files used by the Scramjet browsing page (/sj/). Unmodified copies of the npm packages' dist files:
  scramjet.js, scramjet.wasm        @mercuryworkshop/scramjet 2.1.0              (AGPL-3.0-only)  https://github.com/MercuryWorkshop/scramjet
  controller.api.js / .inject.js / .sw.js   @mercuryworkshop/scramjet-controller 0.1.0   (AGPL-3.0)
  libcurl.mjs  (dist/index.mjs)     @mercuryworkshop/libcurl-transport 2.0.6     (AGPL-3.0)  includes libcurl.js, curl, mbedtls and others (their licences are in the file header)
The controller expects the same major.minor of scramjet as it was built against (2.1.x).
Updating: download newer tarballs with  npm pack <package>,  check them, and replace these files.

# X post request (SPEC §23), 2026-11-26

- **Host:** `x.com` (`X_API_HOST`). The web app calls the API on its own host.
- **Page request (logged in):** `GET /i/api/graphql/dQDdKtt882nl-Km98FJGSQ/TweetDetail` with `variables` (`focalTweetId`), `features` and `fieldToggles`. Response ~195 KB uncompressed: the post plus 42 reply threads.
- **Proved request:** `GET /i/api/graphql/U8lc5aomF5krJzZ9vJ9wxg/TweetResultByRestId?variables={"tweetId":…}&features=…&fieldToggles=…`. The query ID is from X's `main.*.js`. Its 40 feature switches are a subset of `TweetDetail`'s, so the plugin reuses the page's `features` and `fieldToggles`.
- **Response:** `{"data":{"tweetResult":{"result":<Tweet>}}}`. `x-post-response.json` is the post's `result` from the `TweetDetail` capture in that shape: 6,055 bytes.
- **Request size:** the URL is ~4 KB, plus the cookies and auth headers.
- **If X changes the query ID** (it rotates with X's deploys), captures fail with `POLICY_STATUS`. Search X's `main.*.js` for `TweetResultByRestId` and update `PATH` in `frontend/public/plugin/deshmia-x.template.js`.

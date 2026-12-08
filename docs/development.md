# Development

## Verification

Run the default checks without Lassox credentials:

```sh
npm run typecheck
npm test
npm run build
```

Run the optional live smoke test only when you have a valid Lassox API key. Set `LASSO_SMOKE_CVR` to the CVR number of a company you want to look up (the examples in the documentation use the made-up number 41526374):

```sh
LASSO_API_KEY="your-api-key" LASSO_SMOKE_CVR="<cvr>" npm run smoke:live
```

## API Sources

- Lassox docs: <https://docs.lassox.com/>
- Lassox API: <https://api.lassox.com/>

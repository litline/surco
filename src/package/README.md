# @litline/surco

Typed client of the API of [Surco](https://github.com/litline/surco), music by invitation. Plain TypeScript: it works with any framework.

```bash
npm install @litline/surco
```

```ts
import { SurcoApiClient, SurcoApiError } from '@litline/surco';

const surco = new SurcoApiClient('https://surco.example.com');
const [album] = await surco.albums.list();
const { songs } = await surco.albums.get(album.id);
```

- **From the browser** the session cookie goes on its own. The origin of the frontend has to be in `ALLOWED_ORIGINS`.
- **From a server**, for who is using it, pass its cookie: `new SurcoApiClient(url, { cookie })`.
- Every call rejects with `SurcoApiError` (`status`, `code`, `reason`) when the answer is not a 2xx.
- `catalog` and `uploads` are only for who keeps the catalogue. Who listens only receives what is published.

## License

[MIT](https://github.com/litline/surco/blob/main/LICENSE)

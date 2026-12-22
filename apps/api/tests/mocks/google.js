import http from 'node:http';
import { importJWK, SignJWT } from 'jose';

/**
 * Stand-in for Google sign-in in tests: serves the signing keys like
 * https://www.googleapis.com/oauth2/v3/certs and signs ID tokens like Google Identity
 * Services does. The key is a throwaway made for tests only.
 */
export const TEST_GOOGLE_CLIENT_ID = '1234567890-nineenergytest.apps.googleusercontent.com';

const PRIVATE_JWK = {
  kty: 'RSA',
  n: 'yuYUBdHHdKAmoQLAVDac8z19zV9UeilX3k1lnMtdMcZjjSypObPVkTlPgYyeno9mS7RFLxlvYvFE4mXEAyERIEfHQl7J1Yq5EJ88s31vlFqHozJIHhd8sMrmG9dW3amOJptPm7tFBpaO3XTYjWyHwcTX4AM_3v-c18BO5Vj2oQ96A96O3Yw_aS7QRHPcV2cbr5CL1uf1jnOo6F17u1DYgm9M6gfrLzU1azK-bHShDdv0Ou16cOXgNlZKdXU3WqUoR-M24NmfkcRaR1JPgkbJACH7WQquyrG-QpL8zZfz7Dku8fDN9BAuCy0IDGqUYZpXUj1_UrGePRy_bjvofin_Dw',
  e: 'AQAB',
  d: 'UfcOQaeURrXnxQWigqKpVs4RgySusMcA2yozEVtKI7B8SOyw1EGk1gzr5G7VKULO1WhWxock6ziCVl88BvOVwo-cnGBEcwKebmuVjwDuUWUdBD1sytM8KQNeYALm8ZbseQYm68eEQ_wQbMAmN0OPuCR3_OPzKnfieXoTpS0CPN-Wizlnsk4bj11YrAgdY4sORXGvf4GBAh_GYz9J-QAWK8Ub5z9gr0XziuDQCSENwsWRf1PLyn3ykizjs43z2Ru7hqkN2RH4GS7djCh7_OBFHkI04WM_SogDV8l3gEfLEVf5i7vDlt9EOdC_jcxoN6hS5SlMArS3hePCo4HPl4I4gQ',
  p: '5YSuJx5UohmM3HZAbNSta_RD86fpg5XOUU8zLPnrwEsoeauQAXpV2B-98DUPiz6nDlIzHGTOeyloju1JFbE8mlQ7amoQRYuAvlRWGln4d1mYyqDI4DkBEDj9bB9sv6FIS1V2HWzMEovO5ZiACVJDo_mL9rFBnYvSzGOpW1YsyE8',
  q: '4k8h1YcPBfMniUDsAzmohl7Pk_wzNOl3g3MDNjOop1rbkwGOuVLgKzVZLjwuLs6Gzkmal53ckxX3FYp_FQ1YxIq-1hCLAsF5ws-G3eptpe836Ds_n-zyrOX7pK3no94mJlfhfhiFzRFC6U9440O0FVApwzpOJcdj_nBlylKG7UE',
  dp: 'KgaBXOhQ1t2WzUdZxJOsrXeseZDlURK9FGZMGJAqeqtIXf7r_1lHHquxO6p7jiOKszSZ5zkOFb8fRgxstWwejKOfvXxuPk2s5SzMF0ciF7hwIaoPHf9SEoZc4M9gOjZt5l1fo0Oomjy_RYsG5q4JdJzc4-7Q9OgFUSdueyrsSEE',
  dq: 'tnQ__evuc8iO9nxuC0egE_06c7_f9OfJYCQI0dkiPxLkdgfKbqVfb9aJ-NmyDjCZxJTY2yX9oGQUGbzYKjvhdku6AdHCkU01ApfXzvBiyGYt98BU0nXxTO36TNGcMKQ4s68kcEoLDcK95GYbO3bpKEnB8dD_EjxH5OnvVwfkGkE',
  qi: 'lBd_hwubCIUaXzQ4Dnz6INZJS4a7WaavK7XrmudMC35qKOaPs3APTx3wuOaP0nau22Y5uz7AWqtGoV5eL4vgjeCZNcx8iXMeNKSN_C97SbEFgEdWbIKpDGNuaaM-zKT9kzEvcmxZntSQOiIsDn6p3SXvvMa4LoZtiSvD0IPYq64',
  kid: 'nine-test-google',
  alg: 'RS256',
  use: 'sig',
};
const PUBLIC_JWK = Object.fromEntries(
  Object.entries(PRIVATE_JWK).filter(([k]) => !['d', 'p', 'q', 'dp', 'dq', 'qi'].includes(k)),
);

let privateKey;
const key = async () => (privateKey ||= await importJWK(PRIVATE_JWK, 'RS256'));

/** A Google-style ID token. Override any claim (aud, iss, email_verified, exp…). */
export async function signGoogleToken({ sub, email, name = 'Ada Lovelace', ...claims } = {}) {
  const [given, ...rest] = name.split(' ');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: 'https://accounts.google.com',
    aud: TEST_GOOGLE_CLIENT_ID,
    sub,
    email,
    email_verified: true,
    name,
    given_name: given,
    family_name: rest.join(' '),
    iat: now,
    exp: now + 3600,
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: PRIVATE_JWK.kid, typ: 'JWT' })
    .sign(await key());
}

/** Serves the public key; resolves to { url, close }. */
export function startMockGoogle(port = 0) {
  const server = http.createServer((req, res) => {
    if (req.url === '/certs') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ keys: [PUBLIC_JWK] }));
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}/certs`,
        close: () => new Promise((r) => server.close(r)),
      }),
    ),
  );
}

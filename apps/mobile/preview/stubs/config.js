// Pictures from the API (gift images, blog covers) load from the preview server itself.
export default {
  API_URL: typeof location !== 'undefined' ? location.origin : 'https://preview.thenineenergy.com',
  APP_ENV: 'preview',
};

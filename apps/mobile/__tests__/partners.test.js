import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Animated, Linking } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import PartnerStrip from '../src/components/PartnerStrip';
import { ThemeProvider } from '../src/theme';
import { client, server } from './helpers';

const wrap = (ui) => {
  const qc = client();
  return (
    <QueryClientProvider client={qc}>
      <ThemeProvider>{ui}</ThemeProvider>
    </QueryClientProvider>
  );
};

// The slide never ends; the test only needs the layout, so the loop is not started.
const loop = { start: jest.fn(), stop: jest.fn() };
beforeEach(() => jest.spyOn(Animated, 'loop').mockReturnValue(loop));

afterEach(() => {
  global.fetch = undefined;
});

test('partner logos load without signing in and link to the partner', async () => {
  server({
    'GET /partners': [
      200,
      {
        items: [
          {
            id: 1,
            name: 'Ikeja Electric',
            url: 'https://ikejaelectric.com',
            logo: '/media/partners/a.png',
          },
          { id: 2, name: 'VTpass', url: null, logo: '/media/partners/b.png' },
        ],
      },
    ],
  });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const view = await render(wrap(<PartnerStrip />));
  await waitFor(() => expect(screen.getByTestId('partner-strip')).toBeTruthy());
  const [url, init] = global.fetch.mock.calls[0];
  expect(url).toMatch(/\/api\/v1\/partners$/);
  expect(init.headers?.Authorization).toBeUndefined();
  // Two copies of the row for the endless slide, but screen readers hear each partner once.
  expect(screen.getAllByLabelText('VTpass')).toHaveLength(1);
  const link = screen.getAllByLabelText('Ikeja Electric, opens their website')[0];
  await fireEvent.press(link);
  expect(open).toHaveBeenCalledWith('https://ikejaelectric.com');
  await fireEvent(screen.getByTestId('partner-row-0'), 'layout', {
    nativeEvent: { layout: { width: 400, height: 52 } },
  });
  expect(loop.start).toHaveBeenCalled();
  await view.unmount();
  expect(loop.stop).toHaveBeenCalled();
});

test('with no partners, or when the list cannot load, nothing shows', async () => {
  global.fetch = jest.fn(async () => {
    throw new TypeError('Network request failed');
  });
  await render(wrap(<PartnerStrip />));
  await new Promise((r) => setTimeout(r, 1500)); // after the one retry
  expect(screen.queryByTestId('partner-strip')).toBeNull();
});

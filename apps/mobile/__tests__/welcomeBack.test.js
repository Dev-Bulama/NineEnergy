import { fireEvent, render, screen } from '@testing-library/react-native';
import App from '../App';
import { BOOT, USER, client, server } from './helpers';

const CLAIM = {
  error: {
    code: 'CLAIM_REQUIRED',
    message: 'Welcome back to The Nine Energy.',
    details: { email: 'a***@example.com', needsPhone: true },
  },
};

test('a customer from the old app confirms by email code, adds a phone and is signed in', async () => {
  server({
    'GET /bootstrap': [200, BOOT],
    'POST /auth/login': [409, CLAIM],
    'POST /auth/claim/start': (init) => {
      expect(JSON.parse(init.body)).toEqual({ identifier: 'ada@example.com' });
      return [202, { email: 'a***@example.com', phone: null, needsPhone: true, resendIn: 60 }];
    },
    'POST /auth/claim/confirm': (init) => {
      expect(JSON.parse(init.body)).toEqual({
        identifier: 'ada@example.com',
        code: '123456',
        password: 'NewPassw0rd',
        phone: '+2348031234567',
        acceptTerms: true,
        remember: true,
      });
      return [200, { user: USER, tokens: { accessToken: 'a', refreshToken: 'r' } }];
    },
    'GET /dashboard': [200, { balance: 0, unread: 0, recent: [] }],
  });
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByText('I already have an account'));
  await fireEvent.changeText(await screen.findByTestId('login-identifier'), 'ada@example.com');
  await fireEvent.changeText(screen.getByTestId('login-password'), 'old-password1');
  await fireEvent.press(screen.getByTestId('login-submit'));

  expect(await screen.findByText(/more secure platform/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('claim-start'));
  expect(await screen.findByText(/We sent a 6-digit code to a\*\*\*@example.com/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('claim-code'), '12 34 56');
  await fireEvent.changeText(screen.getByTestId('claim-password'), 'NewPassw0rd');
  // The phone number is required when the old app's one wasn't valid.
  await fireEvent.press(screen.getByTestId('claim-terms'));
  await fireEvent.press(screen.getByTestId('claim-submit'));
  expect(await screen.findByText('Enter a valid Nigerian phone number')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('claim-phone'), '0803 123 4567');
  await fireEvent.press(screen.getByTestId('claim-submit'));
  expect(await screen.findByText('Hello, Ada 👋')).toBeTruthy();
});

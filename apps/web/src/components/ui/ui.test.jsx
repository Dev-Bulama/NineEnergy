import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Zap } from 'lucide-react';
import {
  Button,
  StatusBadge,
  Input,
  AmountChipGroup,
  NetworkTileGroup,
  Stepper,
  OrderSummary,
  DataTable,
  Modal,
  Drawer,
  ToastProvider,
  useToast,
  Sparkline,
  StatCard,
  ServiceTile,
  EmptyState,
} from './index.js';

afterEach(() => vi.useRealTimers());

describe('Button', () => {
  it('defaults to type=button and fires onClick', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Pay</Button>);
    const btn = screen.getByRole('button', { name: 'Pay' });
    expect(btn).toHaveAttribute('type', 'button');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('is disabled and busy while loading (prevents double submit)', () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Pay
      </Button>,
    );
    const btn = screen.getByRole('button', { name: /pay/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders as another element', () => {
    render(
      <Button as="a" href="/app">
        Go
      </Button>,
    );
    expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute('href', '/app');
  });
});

describe('StatusBadge', () => {
  it.each([
    ['successful', 'Success'],
    ['delivered', 'Success'],
    ['pending', 'Pending'],
    ['failed', 'Failed'],
    ['reversed', 'Reversed'],
  ])('%s → %s', (status, label) => {
    render(<StatusBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});

describe('Input', () => {
  it('links label, error and aria-invalid', () => {
    render(<Input label="Phone Number" value="1" onChange={() => {}} error="Invalid phone" />);
    const input = screen.getByLabelText('Phone Number');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Invalid phone');
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid phone');
  });

  it('shows a clear button only when there is a value', () => {
    const onClear = vi.fn();
    const { rerender } = render(
      <Input label="Meter" value="" onChange={() => {}} onClear={onClear} />,
    );
    expect(screen.queryByRole('button', { name: 'Clear Meter' })).toBeNull();
    rerender(<Input label="Meter" value="123" onChange={() => {}} onClear={onClear} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear Meter' }));
    expect(onClear).toHaveBeenCalled();
  });
});

function AmountHarness() {
  const [v, setV] = useState(10000);
  const [other, setOther] = useState(false);
  return (
    <AmountChipGroup
      amounts={[10000, 20000, 50000]}
      value={v}
      otherSelected={other}
      onChange={(a) => {
        setOther(false);
        setV(a);
      }}
      onOther={() => setOther(true)}
    />
  );
}

describe('AmountChipGroup', () => {
  it('is a radio group with formatted labels and single selection', () => {
    render(<AmountHarness />);
    expect(screen.getByRole('radiogroup', { name: 'Select Amount' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '₦100' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: '₦500' }));
    expect(screen.getByRole('radio', { name: '₦500' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: '₦100' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(screen.getByRole('radio', { name: 'Other' }));
    expect(screen.getByRole('radio', { name: 'Other' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: '₦500' })).toHaveAttribute('aria-checked', 'false');
  });

  it('supports arrow-key navigation (roving tabindex)', () => {
    render(<AmountHarness />);
    const first = screen.getByRole('radio', { name: '₦100' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = screen.getByRole('radio', { name: '₦200' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-checked', 'true');
    expect(second).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(second, { key: 'ArrowLeft' });
    expect(first).toHaveFocus();
  });
});

describe('NetworkTileGroup', () => {
  it('selects a network', () => {
    const onChange = vi.fn();
    render(
      <NetworkTileGroup
        networks={[{ name: 'MTN' }, { name: 'Glo' }]}
        value="MTN"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radio', { name: 'MTN' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Glo' }));
    expect(onChange).toHaveBeenCalledWith('Glo');
  });
});

describe('Stepper', () => {
  it('marks the current step and completed steps', () => {
    render(<Stepper steps={['Enter Details', 'Confirm Payment', 'Get Token']} current={1} />);
    const items = screen.getAllByRole('listitem').filter((li) => li.textContent);
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    expect(items[0]).toHaveTextContent('(completed)');
    expect(items[2]).not.toHaveAttribute('aria-current');
  });
});

describe('OrderSummary', () => {
  it('renders rows, total and insufficient balance warning', () => {
    render(
      <OrderSummary
        rows={[{ icon: Zap, label: 'Amount', value: '₦100.00' }]}
        total={{ label: 'Total Amount', value: '₦100.00' }}
        balance={{ label: 'Wallet Balance', value: '₦50.00', insufficient: true }}
      />,
    );
    expect(screen.getByText('Total Amount')).toBeInTheDocument();
    expect(screen.getByText('Insufficient balance')).toBeInTheDocument();
  });
});

describe('DataTable', () => {
  const columns = [
    { key: 'name', header: 'Name' },
    { key: 'amt', header: 'Amount', align: 'right' },
  ];

  it('renders a table with caption and rows (plus mobile cards)', () => {
    render(
      <DataTable
        caption="Txns"
        columns={columns}
        rows={[{ id: 1, name: 'Airtime', amt: '₦100' }]}
      />,
    );
    expect(screen.getByRole('table', { name: 'Txns' })).toBeInTheDocument();
    expect(screen.getAllByText('Airtime')).toHaveLength(2);
  });

  it('shows the empty state when there are no rows', () => {
    render(<DataTable columns={columns} rows={[]} empty={{ title: 'No transactions yet' }} />);
    expect(screen.getByText('No transactions yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('marks itself busy while loading', () => {
    const { container } = render(<DataTable columns={columns} rows={[]} loading />);
    expect(container.firstChild).toHaveAttribute('aria-busy', 'true');
  });

  it('calls onRowClick', () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={columns}
        rows={[{ id: 7, name: 'Data', amt: '₦1' }]}
        onRowClick={onRowClick}
      />,
    );
    fireEvent.click(screen.getAllByText('Data')[0]);
    expect(onRowClick).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
  });
});

function ModalHarness({ dismissible = true }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Promo" dismissible={dismissible}>
        <button>First action</button>
        <button>Second action</button>
      </Modal>
    </>
  );
}

describe('Modal', () => {
  it('opens as an accessible dialog, focuses inside, closes on Escape and restores focus', () => {
    render(<ModalHarness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Promo' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('traps Tab focus within the dialog', () => {
    render(<ModalHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const close = screen.getByRole('button', { name: 'Close dialog' }); // first focusable
    const last = screen.getByRole('button', { name: 'Second action' });
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('cannot be dismissed when dismissible=false', () => {
    render(<ModalHarness dismissible={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close dialog' })).toBeNull();
  });
});

describe('Drawer', () => {
  it('renders a labelled dialog and closes via button', () => {
    const onClose = vi.fn();
    render(
      <Drawer open onClose={onClose} title="Menu">
        <a href="#x">Dashboard</a>
      </Drawer>,
    );
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(onClose).toHaveBeenCalled();
  });
});

function ToastHarness() {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast.success('Wallet funded')}>ok</button>
      <button onClick={() => toast.error('Payment failed')}>err</button>
    </>
  );
}

describe('Toast', () => {
  it('announces, auto-dismisses, and can be dismissed manually', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider duration={1000}>
        <ToastHarness />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText('ok'));
    expect(screen.getByRole('status')).toHaveTextContent('Wallet funded');
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.queryByText('Wallet funded')).toBeNull();

    fireEvent.click(screen.getByText('err'));
    expect(screen.getByRole('alert')).toHaveTextContent('Payment failed');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('Payment failed')).toBeNull();
  });

  it('throws outside a provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<ToastHarness />)).toThrow(/ToastProvider/);
    spy.mockRestore();
  });
});

describe('misc', () => {
  it('Sparkline renders nothing for fewer than 2 points and is decorative otherwise', () => {
    const { container, rerender } = render(<Sparkline data={[1]} />);
    expect(container.firstChild).toBeNull();
    rerender(<Sparkline data={[1, 3, 2]} />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('StatCard announces direction of change', () => {
    render(<StatCard label="Users" value="10" delta={-3.2} />);
    expect(screen.getByText(/Down/)).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  it('ServiceTile renders title and CTA as a link', () => {
    render(<ServiceTile href="/app/airtime" icon={Zap} title="Airtime Top-Up" />);
    const link = screen.getByRole('link', { name: /Airtime Top-Up/ });
    expect(link).toHaveAttribute('href', '/app/airtime');
    expect(link).toHaveTextContent('Buy Now');
  });

  it('EmptyState renders title, description and action', () => {
    render(<EmptyState title="Empty" description="Nothing" action={<button>Act</button>} />);
    expect(screen.getByRole('heading', { name: 'Empty' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Act' })).toBeInTheDocument();
  });
});

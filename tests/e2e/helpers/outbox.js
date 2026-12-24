/** The 6-digit code (or reset link) last sent to `to`, from the dev outbox. */
export async function codeFor(request, to, template) {
  for (let i = 0; i < 20; i++) {
    const res = await request.get(`/api/v1/dev/outbox?to=${encodeURIComponent(to)}`);
    const msg = (await res.json()).items.find((m) => m.template === template);
    if (msg)
      return template === 'password_reset'
        ? msg.text.match(/(http\S+)/)[1]
        : msg.text.match(/\b(\d{6})\b/)[1];
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`no ${template} for ${to}`);
}

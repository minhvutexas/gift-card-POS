import { useEffect, useRef, useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { CARD_H, CARD_W, DESIGNS, drawArt, renderGiftCard, type DesignId } from '../../lib/giftCardArt';

/** Landing section: what a shared e-gift card looks like on the customer's phone. */
const T = {
  vi: {
    eyebrow: 'E-gift card',
    title: 'Gửi gift card qua tin nhắn, không cần thẻ nhựa',
    sub: 'Tạo hình gift card đẹp ngay trên điện thoại của tiệm và gửi cho khách qua tin nhắn, email, Zalo hoặc Messenger.',
    steps: [
      'Bán thẻ như bình thường, rồi bấm Share as picture',
      'Chọn mẫu, thêm tên người nhận và lời chúc',
      'Bấm Share và chọn app để gửi',
      'Khách đưa hình ra, thợ quét mã vạch để trừ tiền',
    ],
    designs: 'Chọn mẫu',
    note: 'Hình có số thẻ và mã vạch, nên chỉ gửi cho đúng khách. Cũng in ra giấy được khi tiệm hết thẻ nhựa.',
    to: 'Anna',
    message: 'Chúc mừng sinh nhật! Thư giãn nhé.',
    chatText: 'Amazing Nails & Spa gift card: $100.00. Card number 3460010042.',
    delivered: 'Đã gửi',
    preview: 'Ví dụ gift card gửi qua tin nhắn',
    cardAlt: 'Hình gift card mẫu: Amazing Nails & Spa, $100, có mã vạch và số thẻ',
  },
  en: {
    eyebrow: 'E-gift cards',
    title: 'Send a gift card by text, no plastic card needed',
    sub: 'Make a good-looking gift card picture right on the salon’s phone and send it by text, email, WhatsApp or Messenger.',
    steps: [
      'Sell a card as usual, then tap Share as picture',
      'Pick a design, add the name and a message',
      'Tap Share and choose an app to send it',
      'The customer shows the picture, staff scan the barcode',
    ],
    designs: 'Designs',
    note: 'The picture has the card number and barcode, so send it only to the right person. You can also print it when you run out of plastic cards.',
    to: 'Anna',
    message: 'Happy birthday! Enjoy your day.',
    chatText: 'Amazing Nails & Spa gift card: $100.00. Card number 3460010042.',
    delivered: 'Delivered',
    preview: 'Example of a gift card sent by text',
    cardAlt: 'Sample gift card picture: Amazing Nails & Spa, $100, with barcode and card number',
  },
};

const IDS = Object.keys(DESIGNS) as DesignId[];

function Swatch({ id }: { id: DesignId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(c.width / CARD_W, 0, 0, c.height / CARD_H, 0, 0);
    drawArt(ctx, DESIGNS[id]);
  }, [id]);
  return <canvas ref={ref} width={160} height={101} className="block h-auto w-full rounded-md" aria-hidden />;
}

export function EGiftSection({ lang }: { lang: 'vi' | 'en' }) {
  const t = T[lang];
  const [design, setDesign] = useState<DesignId>('ribbon');
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const c = renderGiftCard(
      {
        design,
        salon: 'Amazing Nails & Spa',
        amount: '$100.00',
        cardNumber: '3460010042',
        balanceUrl: 'giftcards.unijv.com/k/your-salon',
        to: t.to,
        message: t.message,
      },
      0.5,
    );
    setSrc(c.toDataURL('image/png'));
  }, [design, t.to, t.message]);

  return (
    <section id="egift" aria-labelledby="egift-title" className="scroll-mt-20">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-16">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-700 dark:text-brand-300">
            <Share2 className="h-4 w-4" aria-hidden />
            {t.eyebrow}
          </div>
          <h2 id="egift-title" className="mt-2 max-w-xl text-2xl font-semibold tracking-tight text-balance">
            {t.title}
          </h2>
          <p className="mt-2 max-w-xl text-zinc-600 dark:text-zinc-300">{t.sub}</p>
          <ol className="mt-6 space-y-3">
            {t.steps.map((s, i) => (
              <li key={s} className="flex gap-3">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-sm font-semibold text-white dark:bg-white dark:text-zinc-900"
                  aria-hidden
                >
                  {i + 1}
                </span>
                <span className="pt-0.5">{s}</span>
              </li>
            ))}
          </ol>
          <fieldset className="mt-7">
            <legend className="text-sm font-semibold">{t.designs}</legend>
            <div className="mt-2 grid max-w-md grid-cols-4 gap-2">
              {IDS.map((id) => (
                <label
                  key={id}
                  className={`cursor-pointer rounded-lg p-1 ring-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600 ${design === id ? 'ring-zinc-900 dark:ring-white' : 'ring-transparent hover:ring-zinc-300 dark:hover:ring-zinc-600'}`}
                >
                  <input type="radio" name="egift-design" value={id} checked={design === id} onChange={() => setDesign(id)} className="sr-only" />
                  <Swatch id={id} />
                  <span className="mt-1 block text-center text-xs font-medium">{DESIGNS[id].name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="mt-5 max-w-xl text-sm text-zinc-500 dark:text-zinc-400">{t.note}</p>
        </div>

        {/* Phone showing the received message */}
        <figure className="mx-auto w-full max-w-[360px]">
          <div className="rounded-[2.25rem] border border-zinc-300 bg-zinc-900 p-2.5 shadow-sm dark:border-zinc-700">
            <div className="overflow-hidden rounded-[1.75rem] bg-white dark:bg-zinc-950">
              <div className="flex items-center gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-200 text-sm font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  aria-hidden
                >
                  A
                </span>
                <span className="font-semibold">{t.to}</span>
              </div>
              <div className="space-y-2 px-3 py-4">
                <div className="ml-auto w-[88%] overflow-hidden rounded-2xl rounded-br-md bg-zinc-100 dark:bg-zinc-800">
                  {src ? (
                    <img src={src} alt={t.cardAlt} width={750} height={473} className="block h-auto w-full" />
                  ) : (
                    <div className="aspect-[1500/946] w-full bg-zinc-200 dark:bg-zinc-700" />
                  )}
                </div>
                <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2 text-sm text-white">{t.chatText}</p>
                <p className="flex items-center justify-end gap-1 pr-1 text-xs text-zinc-500 dark:text-zinc-400">
                  <Check className="h-3.5 w-3.5" aria-hidden />
                  {t.delivered}
                </p>
              </div>
            </div>
          </div>
          <figcaption className="sr-only">{t.preview}</figcaption>
        </figure>
      </div>
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, Share2, TriangleAlert } from 'lucide-react';
import { Button, Field, fmtDate, holderName, inputCls, Modal } from '../../components/ui';
import { formatCents } from '../../lib/money';
import { useSession } from '../../lib/session';
import { useToast } from '../../lib/toast';
import type { Card } from '../../lib/types';
import { CARD_H, CARD_W, DESIGNS, canvasToBlob, drawArt, renderGiftCard, type DesignId } from '../../lib/giftCardArt';

const DESIGN_IDS = Object.keys(DESIGNS) as DesignId[];
const MESSAGE_MAX = 80;

/** Small art-only swatch for the design picker. */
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

/**
 * Share a gift card as a picture: our own card art + amount + barcode + card
 * number + balance link. Uses the phone's share menu (Messages, Mail, Zalo…),
 * or saves / prints the image when sharing files is not supported.
 */
export function ShareCardModal({ card, onClose }: { card: Card; onClose: () => void }) {
  const { me } = useSession();
  const toast = useToast();
  const [design, setDesign] = useState<DesignId>('ribbon');
  const [to, setTo] = useState(() => (card.customer && !card.customer.erased ? holderName(card.customer) : ''));
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);

  const salon = me?.settings.general.business_name?.trim() || me?.business.name || 'Gift Card';
  const balanceUrl = `${window.location.host}/k/${me?.business.slug ?? ''}`;
  const amount = formatCents(card.balance_cents, card.currency);
  const fileName = `gift-card-${card.card_number}.png`;

  // Make the image ahead of time: the share call must run straight from the tap.
  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const canvas = renderGiftCard({
        design,
        salon,
        amount,
        cardNumber: card.card_number,
        balanceUrl,
        expires: card.expires_at ? fmtDate(card.expires_at, me?.settings.general.timezone) : null,
        to,
        message,
      });
      const blob = await canvasToBlob(canvas);
      if (cancelled) return;
      setFile(new File([blob], fileName, { type: 'image/png' }));
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [design, salon, amount, card.card_number, card.expires_at, balanceUrl, to, message, fileName, me?.settings.general.timezone]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const canShareFiles = useMemo(() => {
    try {
      const probe = new File([new Blob(['x'], { type: 'image/png' })], 'x.png', { type: 'image/png' });
      return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [probe] });
    } catch {
      return false;
    }
  }, []);

  const shareText = `${salon} gift card: ${amount}. Card number ${card.card_number}. Check your balance at https://${balanceUrl}`;

  const download = () => {
    if (!file || !preview) return;
    const a = document.createElement('a');
    a.href = preview;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const share = async () => {
    if (!file) return;
    if (!canShareFiles) return download();
    try {
      await navigator.share({ files: [file], title: `${salon} gift card`, text: shareText });
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return; // closed the share menu
      toast.push({ kind: 'error', title: 'Could not open the share menu', message: 'Save the image instead, then send it from Photos or Files.', action: { label: 'Save image', onClick: download } });
    }
  };

  const print = async () => {
    setPrinting(true);
    await new Promise((r) => setTimeout(r, 60)); // let the print node paint
    window.print();
    setTimeout(() => setPrinting(false), 500);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Share gift card"
      size="lg"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={print} disabled={!preview}>
            <Printer className="h-4 w-4" aria-hidden /> Print
          </Button>
          <Button variant="secondary" onClick={download} disabled={!preview}>
            <Download className="h-4 w-4" aria-hidden /> Save image
          </Button>
          {canShareFiles && (
            <Button onClick={share} disabled={!file}>
              <Share2 className="h-4 w-4" aria-hidden /> Share
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <div className="overflow-hidden rounded-xl bg-zinc-100 p-2 dark:bg-zinc-800" style={{ aspectRatio: `${CARD_W} / ${CARD_H}` }}>
          {preview ? (
            <img src={preview} alt={`Gift card image: ${salon}, ${amount}, card ${card.card_number}`} className="h-full w-full object-contain" />
          ) : (
            <div className="h-full w-full animate-pulse rounded-lg bg-zinc-200 dark:bg-zinc-700" />
          )}
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-zinc-700 dark:text-zinc-200">Design</legend>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {DESIGN_IDS.map((id) => (
              <label
                key={id}
                className={`cursor-pointer rounded-lg p-1 ring-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600 ${design === id ? 'ring-zinc-900 dark:ring-white' : 'ring-transparent hover:ring-zinc-300 dark:hover:ring-zinc-600'}`}
              >
                <input type="radio" name="share-design" value={id} checked={design === id} onChange={() => setDesign(id)} className="sr-only" />
                <Swatch id={id} />
                <span className="mt-1 block truncate text-center text-xs font-medium">{DESIGNS[id].name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="For (optional)" htmlFor="share-to">
            <input id="share-to" className={inputCls} value={to} maxLength={40} onChange={(e) => setTo(e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Message (optional)" htmlFor="share-msg" hint={`${message.length}/${MESSAGE_MAX}`}>
            <input id="share-msg" className={inputCls} value={message} maxLength={MESSAGE_MAX} onChange={(e) => setMessage(e.target.value)} placeholder="Happy birthday!" autoComplete="off" />
          </Field>
        </div>

        <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-100">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            This picture works like cash: anyone with the card number can spend the balance. Send it only to the customer.
            {card.has_pin ? ' The card PIN is not on the picture.' : ''}
          </span>
        </p>
        {!canShareFiles && <p className="text-sm text-zinc-600 dark:text-zinc-300">This browser can’t share files. Save the image, then send it from Photos, Files or your email app.</p>}
      </div>

      {printing &&
        preview &&
        createPortal(
          <div id="print-giftcard">
            <img src={preview} alt="" />
          </div>,
          document.body,
        )}
    </Modal>
  );
}

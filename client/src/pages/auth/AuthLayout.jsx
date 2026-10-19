import { LayerCard, Text } from '@cloudflare/kumo';
import { WordBackground } from '../../components/auth/WordBackground.jsx';
import { WORDS } from '../../data/words.js';

// The frame for the pages a guest sees (login, reset password): brand above one centred card,
// over a field of course names. Dark mode is set here rather than on <html>: the app is light.
// The card is Kumo's layered LayerCard: a header strip (title, optional `meta` on the right), the
// page's content on the inset panel, and an optional `footer` strip for a secondary link.
export function AuthLayout({ title, subtitle, meta, footer, testId, children }) {
  return (
    <main
      data-mode="dark"
      data-testid={testId}
      className="kumo-scope relative min-h-screen overflow-hidden bg-kumo-canvas text-kumo-default"
    >
      <WordBackground words={WORDS} />
      <div className="relative z-10 grid min-h-screen place-items-center px-4 py-12">
        <div className="flex w-full max-w-[400px] flex-col gap-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-9 place-items-center rounded-lg bg-kumo-brand text-lg font-bold text-kumo-inverse"
            >
              A
            </span>
            <span className="text-xl font-semibold text-kumo-strong">Advisely</span>
          </div>
          <LayerCard className="p-1">
            <LayerCard.Secondary className="justify-between gap-3">
              <Text variant="heading" as="h1">
                {title}
              </Text>
              {meta}
            </LayerCard.Secondary>
            <LayerCard.Primary className="gap-6 p-5 md:p-6">
              {subtitle && <Text variant="secondary">{subtitle}</Text>}
              {children}
            </LayerCard.Primary>
            {footer && <LayerCard.Secondary className="text-sm">{footer}</LayerCard.Secondary>}
          </LayerCard>
        </div>
      </div>
    </main>
  );
}

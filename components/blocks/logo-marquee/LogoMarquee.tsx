import Image from 'next/image';
import { Marquee } from '@/components/motion';
import { getClientLogos } from '@/lib/data/content';
import type { BlockProps } from '../types';
import type { LogoMarqueeProps } from './schema';

export async function LogoMarquee({ block, props, ctx }: BlockProps<LogoMarqueeProps>) {
  const off = block.animation !== 'marquee';

  if (props.source === 'text') {
    const items = props.items.filter((i) => i.text);
    if (items.length === 0) return null;
    return (
      <div>
        {props.title ? <p className="container eyebrow mb-6">{props.title}</p> : null}
        <Marquee disabled={off} durationSeconds={props.speed} className={off ? 'container' : undefined}>
          {items.map((item) => (
            <span
              key={item.text}
              className="flex items-center gap-12 whitespace-nowrap font-display text-[clamp(1.75rem,3.2vw,3rem)] leading-none"
            >
              {item.text}
              <span className="size-2.5 rounded-full bg-brand" aria-hidden="true" />
            </span>
          ))}
        </Marquee>
      </div>
    );
  }

  // Real client logos only. No rows → render nothing (never show invented clients).
  const logos = await getClientLogos();
  if (logos.length === 0) {
    return ctx.preview ? (
      <div className="container text-sm text-muted-foreground">
        Client logos: hidden on the live site until you add real logos (with permission) in Admin → Content →
        Client logos.
      </div>
    ) : null;
  }
  return (
    <div>
      {props.title ? <p className="container eyebrow mb-6">{props.title}</p> : null}
      <Marquee disabled={off} durationSeconds={props.speed} className={off ? 'container' : undefined}>
        {logos.map((logo) => (
          <span key={logo.id} className="relative block h-10 w-32 shrink-0 opacity-70 grayscale">
            <Image
              src={logo.logo}
              alt={logo.name}
              fill
              sizes="128px"
              className="object-contain"
              unoptimized={logo.logo.endsWith('.svg')}
            />
          </span>
        ))}
      </Marquee>
    </div>
  );
}

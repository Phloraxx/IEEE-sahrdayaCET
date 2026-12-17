import { describe, expect, it } from 'vitest';
import { publicMeta } from '@/lib/public-meta';

const page = {
  title: 'Pip & friends | IEEE Sahrdaya',
  path: '/events/pip',
  parent: { name: 'Events', path: '/events' },
  description: 'Meet Pip at Sahrdaya.',
};

describe('public page metadata', () => {
  it('uses absolute URLs and one matching image description on both networks', () => {
    const tags = publicMeta({ ...page, image: '/media/pip.webp', imageAlt: 'Pip at sunset' });
    expect(tags).toContainEqual({ property: 'og:image', content: 'https://ieeesahrdaya.com/media/pip.webp' });
    expect(tags).toContainEqual({ name: 'twitter:image:alt', content: 'Pip at sunset' });
    expect(tags).toContainEqual({ property: 'og:image:alt', content: 'Pip at sunset' });
    expect(tags).not.toContainEqual(expect.objectContaining({ property: 'og:image:width' }));
    expect(tags).toContainEqual({ 'script:ld+json': expect.objectContaining({
      '@type': 'BreadcrumbList',
      itemListElement: [
        expect.objectContaining({ position: 1, item: 'https://ieeesahrdaya.com/' }),
        expect.objectContaining({ position: 2, item: 'https://ieeesahrdaya.com/events' }),
        expect.objectContaining({ position: 3, name: 'Pip & friends', item: 'https://ieeesahrdaya.com/events/pip' }),
      ],
    }) });
  });

  it('does not invent a breadcrumb for the root, and shortens long excerpts between words', () => {
    const tags = publicMeta({ ...page, path: '/', description: 'A workshop for students. '.repeat(12) });
    expect(tags.some(tag => 'script:ld+json' in tag)).toBe(false);
    expect(tags).toContainEqual({ name: 'description', content: `${'A workshop for students. '.repeat(6)}A…` });
    expect(tags).toContainEqual({ property: 'og:image:width', content: '1200' });
  });
});

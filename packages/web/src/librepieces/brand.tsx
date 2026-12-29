import { t } from 'i18next';

import { cn } from '@/lib/utils';

const MarkPaths = () => (
  <>
    <path
      d="M18 8H44V15.97A13 13 0 0 0 44 39.03V60.97A13 13 0 0 0 44 84.03V92H18A10 10 0 0 1 8 82V18A10 10 0 0 1 18 8Z"
      fill="#5B21B6"
    />
    <path
      d="M50 8H82A10 10 0 0 1 92 18V47H82.53A13 13 0 0 0 59.47 47H50V34.5A7 7 0 0 1 50 20.5Z"
      fill="#7C3AED"
    />
    <path
      d="M50 53H64A7 7 0 0 1 78 53H92V82A10 10 0 0 1 82 92H50V79.5A7 7 0 0 1 50 65.5Z"
      fill="#C084FC"
    />
  </>
);

export const LibrePiecesWordmark = ({ className }: { className?: string }) => (
  <svg
    className={cn('h-full w-auto text-gray-12', className)}
    viewBox="0 0 410 100"
    fill="none"
    role="img"
    aria-label={t('logo')}
    xmlns="http://www.w3.org/2000/svg"
  >
    <MarkPaths />
    <text
      x="116"
      y="70"
      fontSize="56"
      fontWeight="600"
      fill="currentColor"
      textLength="286"
      lengthAdjust="spacingAndGlyphs"
      style={{ fontFamily: 'inherit' }}
    >
      LibrePieces
    </text>
  </svg>
);
LibrePiecesWordmark.displayName = 'LibrePiecesWordmark';

export const LibrePiecesMark = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 100 100"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <MarkPaths />
  </svg>
);
LibrePiecesMark.displayName = 'LibrePiecesMark';

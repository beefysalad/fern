type FernLogoProps = {
  /** Height of the mark in pixels. The wordmark scales with it. */
  size?: number;
  withWordmark?: boolean;
};

/** Path-drawn identity: no font or image request, and one accessible name. */
export function FernLogo({ size = 24, withWordmark = true }: FernLogoProps) {
  return (
    <span className="fern-logo" role="img" aria-label="Fern" style={{ gap: size * 10 / 24 }}>
      <span className="logo-mark" style={{ width: size, height: size, borderRadius: size * 9 / 32 }}>
        <svg width={size} height={size} viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" focusable="false">
          <path d="M8.1 26.3 Q8.6 24.5 9.4 22.6 C5.9 21.4 4.1 18.8 4.3 15.2 Q4.35 14.5 5 14.7 C8.3 15.5 10 17.6 10.6 20 Q11.5 18 12.65 16.2 C9.7 14 9.2 10.7 10.35 7.85 Q10.6 7.2 11.2 7.6 C13.9 9.25 14.6 12 14.15 14 Q15.25 12.5 16.35 11.15 C16.5 6.9 19.2 4.45 23.45 4.05 Q24.2 4 24 4.8 C23.1 8.5 20.9 10.6 17.95 11.85 Q16.6 13.2 15.55 14.9 C19.1 12.35 22.7 11.95 26.85 13.05 Q27.55 13.25 27.05 13.85 C23.95 17.65 19.85 18.55 14.5 16.65 Q13.15 19 12.3 21.1 C16.05 18.85 20.35 18.9 24.05 20.55 Q24.7 20.85 24.1 21.4 C20.4 24.75 15.95 24.95 11.55 23.15 Q10.9 25.1 10.5 26.95 C10.15 28.5 7.65 28 8.1 26.3Z" />
        </svg>
      </span>
      {withWordmark && (
        <svg className="fern-wordmark" width={size * 73 / 32} height={size} viewBox="0 0 73 32" fill="currentColor" aria-hidden="true" focusable="false">
          <path fillRule="evenodd" d="M2 5H18V9H6.5V14H16V18H6.5V27H2ZM38 19.5H25.2C25.6 22.3 27.5 23.8 30.3 23.8C32.4 23.8 34.1 23 35.6 21.9L37.7 24.5C35.8 26.3 33.3 27.3 30.1 27.3C24.6 27.3 21 23.6 21 18.7C21 13.7 24.5 10.2 29.7 10.2C34.8 10.2 38 13.5 38 18.6V19.5ZM25.3 16.5H33.8C33.5 14.5 32.1 13.2 29.7 13.2C27.5 13.2 25.8 14.4 25.3 16.5ZM41 10.5H45V13C46.6 10.8 48.6 10.1 51.5 10.3V14.3C47 13.8 45.2 16.2 45.2 20.3V27H41ZM55 10.5H59V12.6C60.3 11 62 10.2 64.3 10.2C68.7 10.2 71 12.9 71 17.5V27H66.8V18.1C66.8 15.3 65.7 13.9 63.5 13.9C60.9 13.9 59.2 15.6 59.2 18.5V27H55Z" />
        </svg>
      )}
    </span>
  );
}

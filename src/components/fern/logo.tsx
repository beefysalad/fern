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
          <path d="M11.4 24.2C6.2 23.7 3.6 20.9 3 17.6C7.7 18 10.6 20.1 11.4 24.2ZM12 23.5C15.1 20.4 19.2 19.4 24 20C21.1 23.5 17 25 12 23.5ZM14.3 18.3C10.3 17.9 8.1 15.1 8 11.7C11.6 12.2 14.1 14.8 14.3 18.3ZM15 17.7C17.7 14.8 21.5 13.9 25.4 14.7C22.8 17.7 19.3 19 15 17.7ZM18.1 12.6C15.2 11.8 13.9 9.4 14.5 6.5C17.5 7.1 18.8 9.5 18.1 12.6ZM19.1 11.6C21.3 9.2 24 8.4 27 9C24.8 11.4 22.4 12.7 19.1 11.6ZM21.4 8.1C20.5 5.5 21.5 3.5 24.4 2.3C25.1 4.9 24 7.2 21.4 8.1Z" />
          <path d="M9 28C11 20 17 12 22.8 4.8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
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

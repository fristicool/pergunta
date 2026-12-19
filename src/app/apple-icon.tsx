import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#191919',
        }}
      >
        <svg
          width="156"
          height="156"
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M10.25 23.5V8.5H17.2C20.45 8.5 22.75 10.45 22.75 13.45C22.75 16.45 20.45 18.4 17.2 18.4H10.25"
            stroke="#FFFFFF"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="21.5" cy="22.3" r="2.1" fill="#F26444" />
        </svg>
      </div>
    ),
    { ...size }
  );
}

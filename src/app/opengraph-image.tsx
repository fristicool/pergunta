import { ImageResponse } from 'next/og';

export const alt =
  'Pergunta — Tally-Style Programmable Form Builder for Developers';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  const badges = [
    '27 Block Types',
    'client.js Hooks',
    'Sandboxed node:vm',
    'ctx.kv Store',
    'HMAC Webhooks',
    'Self-Hostable',
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#FFFFFF',
          color: '#37352F',
          padding: '64px 72px',
          border: '1px solid #EBEBEA',
          fontFamily: 'sans-serif',
        }}
      >
        {/* Top Row: Brand */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 10,
                background: '#191919',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 28,
                fontWeight: 700,
              }}
            >
              P
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 28,
                fontWeight: 700,
                color: '#191919',
                letterSpacing: -0.5,
              }}
            >
              Pergunta
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              fontSize: 20,
              color: '#787774',
              background: '#FBFBFB',
              border: '1px solid #EBEBEA',
              borderRadius: 999,
              padding: '8px 20px',
            }}
          >
            pergunta.eu
          </div>
        </div>

        {/* Center Headline */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
            maxWidth: 980,
          }}
        >
          <div
            style={{
              display: 'flex',
              fontSize: 60,
              fontWeight: 800,
              lineHeight: 1.08,
              color: '#191919',
              letterSpacing: -2,
            }}
          >
            Tally-style forms, programmable end to end.
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: 26,
              lineHeight: 1.4,
              color: '#787774',
            }}
          >
            Notion-like /slash block editor paired with reactive client.js
            hooks, sandboxed server-side onSubmit actions, persistent KV state,
            and HMAC-signed webhooks.
          </div>
        </div>

        {/* Bottom Badges */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          {badges.map((badge) => (
            <div
              key={badge}
              style={{
                display: 'flex',
                fontSize: 18,
                fontWeight: 600,
                color: '#37352F',
                background: '#FBFBFB',
                border: '1px solid #DFDFDE',
                borderRadius: 8,
                padding: '10px 18px',
              }}
            >
              {badge}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size }
  );
}

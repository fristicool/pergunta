import { ImageResponse } from 'next/og';

export const alt =
  'Pergunta — Tally-Style Programmable Form Builder for Developers';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  const pills = ['27 Blocks', 'client.js', 'node:vm', 'ctx.kv', 'HMAC Webhooks'];

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          background: '#FFFFFF',
          color: '#37352F',
          fontFamily: 'sans-serif',
        }}
      >
        {/* Left Editorial Column */}
        <div
          style={{
            width: 720,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '56px 56px 56px 64px',
            borderRight: '1px solid #EBE9E4',
          }}
        >
          {/* Brand Row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <svg
              width="42"
              height="42"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect width="32" height="32" rx="7.5" fill="#191919" />
              <path
                d="M10.25 23.5V8.5H17.2C20.45 8.5 22.75 10.45 22.75 13.45C22.75 16.45 20.45 18.4 17.2 18.4H10.25"
                stroke="#FFFFFF"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="21.5" cy="22.3" r="2.1" fill="#F26444" />
            </svg>
            <div
              style={{
                display: 'flex',
                fontSize: 28,
                fontWeight: 700,
                color: '#191919',
                letterSpacing: -0.6,
              }}
            >
              Pergunta
            </div>
          </div>

          {/* Headline + Subtitle */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div
              style={{
                display: 'flex',
                fontSize: 54,
                fontWeight: 800,
                lineHeight: 1.07,
                color: '#191919',
                letterSpacing: -2,
              }}
            >
              Tally-style forms, programmable end to end.
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 22,
                lineHeight: 1.45,
                color: '#787774',
              }}
            >
              Notion-like /slash block editor with reactive client.js hooks,
              sandboxed server actions, KV state, and HMAC-signed webhooks.
            </div>
          </div>

          {/* Pills + Domain */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {pills.map((pill) => (
                <div
                  key={pill}
                  style={{
                    display: 'flex',
                    fontSize: 16,
                    fontWeight: 600,
                    color: '#37352F',
                    background: '#FAF9F7',
                    border: '1px solid #DCDAD3',
                    borderRadius: 7,
                    padding: '7px 14px',
                  }}
                >
                  {pill}
                </div>
              ))}
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 18,
                fontWeight: 600,
                color: '#9B9A97',
              }}
            >
              pergunta.eu
            </div>
          </div>
        </div>

        {/* Right Code + Output Column */}
        <div
          style={{
            width: 480,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 18,
            padding: '48px 44px',
            background: '#FAF9F7',
          }}
        >
          {/* Dark Code Card */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: '#191918',
              borderRadius: 12,
              border: '1px solid #2A2A28',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '12px 18px',
                borderBottom: '1px solid #2A2A28',
                fontSize: 13,
                color: '#A8A7A2',
              }}
            >
              <div style={{ display: 'flex' }}>server.js</div>
              <div style={{ display: 'flex', color: '#F26444' }}>node:vm</div>
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '18px 20px',
                gap: 6,
                fontSize: 14,
                fontFamily: 'monospace',
                color: '#ECEBE8',
              }}
            >
              <div style={{ display: 'flex' }}>
                <span style={{ color: '#F26444' }}>async function</span>
                <span>&nbsp;onSubmit(&#123; values, ctx &#125;) &#123;</span>
              </div>
              <div style={{ display: 'flex', color: '#D4D3CE' }}>
                &nbsp;&nbsp;const n = values.attendees.length;
              </div>
              <div style={{ display: 'flex', color: '#D4D3CE' }}>
                &nbsp;&nbsp;const total = n * 100 * 1.21;
              </div>
              <div style={{ display: 'flex', color: '#D4D3CE' }}>
                &nbsp;&nbsp;const seq = await ctx.kv.incr(&apos;seq&apos;);
              </div>
              <div style={{ display: 'flex', color: '#34D399' }}>
                &nbsp;&nbsp;return &#123; ref: &apos;PG-&apos; + seq, total &#125;;
              </div>
              <div style={{ display: 'flex' }}>&#125;</div>
            </div>
          </div>

          {/* Live Output Card */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: '#FFFFFF',
              borderRadius: 10,
              border: '1px solid #EBE9E4',
              padding: '16px 20px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', fontSize: 12, color: '#9B9A97' }}>
                LIVE OUTPUT
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: 20,
                  fontWeight: 700,
                  color: '#191919',
                }}
              >
                €242.00 · PG-000042
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 13,
                fontWeight: 600,
                color: '#E04826',
                background: '#FEF3F0',
                border: '1px solid #F9CFC4',
                borderRadius: 999,
                padding: '5px 12px',
              }}
            >
              Verified
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}

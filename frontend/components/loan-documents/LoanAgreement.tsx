'use client'
import { useMemo } from 'react'
import { AgreementData, AgreementLang, buildAgreement } from '@/lib/loanAgreement'
import { GU_FONT } from '@/lib/fonts'

const cell: React.CSSProperties = { border: '1px solid #777', padding: '6px 8px', verticalAlign: 'top' }

/** The formal Loan Agreement as a white "paper" page, in one language. */
export function LoanAgreement({ data, lang }: { data: AgreementData; lang: AgreementLang }) {
  const items = useMemo(() => buildAgreement(lang, data), [lang, data])
  const font = lang === 'gu' ? GU_FONT : '"Times New Roman", Times, serif'

  return (
    <div className="doc-agreement" style={{ fontFamily: font, color: '#0f172a', background: '#fff', fontSize: 13, lineHeight: 1.65, padding: '24px 28px' }}>
      {items.map((it, i) => {
        switch (it.k) {
          case 'title':
            return <h1 key={i} style={{ textAlign: 'center', fontSize: 20, fontWeight: 700, margin: '0 0 16px', letterSpacing: 1 }}>{it.text}</h1>
          case 'heading':
            return <h2 key={i} style={{ fontSize: 14, fontWeight: 700, margin: '18px 0 6px' }}>{it.text}</h2>
          case 'subhead':
            return <p key={i} style={{ fontWeight: 700, margin: '14px 0 6px' }}>{it.text}</p>
          case 'clause':
            return <p key={i} style={{ margin: '0 0 6px', paddingLeft: 18, textAlign: 'justify' }}>{it.text}</p>
          case 'witness':
            return <p key={i} style={{ margin: '16px 0 8px', whiteSpace: 'pre-wrap' }}>{it.text}</p>
          case 'scheduleTitle':
            return <h2 key={i} style={{ textAlign: 'center', fontSize: 15, fontWeight: 700, margin: '28px 0 10px', breakBefore: 'page' }}>{it.text}</h2>
          case 'sign':
            return (
              <table key={i} style={{ width: '100%', borderCollapse: 'collapse', margin: '10px 0', breakInside: 'avoid' }}>
                <tbody>
                  {it.rows.map((r, ri) => (
                    <tr key={ri}>{r.map((c, ci) => <td key={ci} style={{ ...cell, fontWeight: ri === 0 || ci === 0 ? 700 : 400, height: ri === 1 ? 54 : undefined }}>{c}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            )
          case 'schedule':
            return (
              <table key={i} style={{ width: '100%', borderCollapse: 'collapse', margin: '6px 0' }}>
                <tbody>
                  {it.rows.map((r, ri) => (
                    <tr key={ri} style={{ breakInside: 'avoid' }}>
                      <td style={{ ...cell, width: '38%', fontWeight: 700, background: ri === 0 ? '#f1f5f9' : undefined }}>{r[0]}</td>
                      <td style={{ ...cell, fontWeight: ri === 0 ? 700 : 400, background: ri === 0 ? '#f1f5f9' : undefined }}>{r[1]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          case 'repayment':
            return (
              <table key={i} style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead><tr>{it.labels.map(l => <th key={l} style={{ ...cell, background: '#f1f5f9', textAlign: 'left' }}>{l}</th>)}</tr></thead>
                <tbody>
                  {it.rows.map(r => (
                    <tr key={r.no} style={{ breakInside: 'avoid' }}>
                      <td style={cell}>{r.no}</td>
                      <td style={cell}>{r.due ? r.due.toLocaleDateString('en-GB') : `${it.monthWord} ${r.no}`}</td>
                      <td style={cell}>{r.emi.toLocaleString('en-IN')}</td>
                      <td style={cell}>{r.principal.toLocaleString('en-IN')}</td>
                      <td style={cell}>{r.interest.toLocaleString('en-IN')}</td>
                      <td style={cell}>{r.balance.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          default:
            return <p key={i} style={{ margin: '0 0 8px', textAlign: 'justify' }}>{it.text}</p>
        }
      })}
    </div>
  )
}

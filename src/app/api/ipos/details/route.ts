import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const url = searchParams.get('url');
    const ipoName = searchParams.get('name') || '';

    if (!url && !ipoName) {
      return NextResponse.json({ error: 'URL or name parameter is required' }, { status: 400 });
    }

    let targetUrl = url || '';
    if (targetUrl.includes('/gmp/')) {
      targetUrl = targetUrl.replace('/gmp/', '/ipo/');
    }

    const [igResponse, masterHomeRes] = await Promise.all([
      targetUrl
        ? fetch(targetUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
              'Accept': 'text/html'
            },
            cache: 'no-store'
          }).catch(() => null)
        : Promise.resolve(null),
      ipoName
        ? fetch('https://ipomaster.net/', {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            cache: 'no-store'
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const html = igResponse && igResponse.ok ? await igResponse.text() : '';
    const $ = cheerio.load(html || '<html><body></body></html>');
    
    const details: any = {
      issueType: 'Book Build Issue',
      issueSize: '',
      freshIssue: '',
      ofs: '',
      faceValue: '₹10 Per Equity Share',
      priceBand: '',
      employeeDiscount: '',
      registrar: 'TBA',
      leadManagers: '',
      allotmentDate: 'TBA',
      refundsDate: 'TBA',
      dematDate: 'TBA',
      listingDate: 'TBA',
      subsQib: '--',
      subsNii: '--',
      subsRetail: '--',
      subsTotal: '--',
      gmpHistory: [] as Array<{
        date: string;
        gmp: number;
        gmpPct: number;
        change: string;
        estListing: string;
        estGain: string;
      }>,
      allotmentUrl: '',
      quotas: [],
      reservationNote: '',
      hasShareholdersQuota: false,
      financials: [],
      valuation: {},
    };

    // 1. Scan for Shareholder / Employee Reservation Notes in text
    $('h2, h3').each((_, h) => {
      const heading = $(h).text().toLowerCase();
      if (heading.includes('shareholder') || heading.includes('reservation')) {
        const nextP = $(h).next('p').text().trim();
        if (nextP && nextP.length > 20) {
          details.reservationNote = nextP;
        }
      }
    });

    $('table').each((_, tbl) => {
      const rows = $(tbl).find('tr');
      const tableText = $(tbl).text().toLowerCase();
      const headerText = $(tbl).find('thead').text().toLowerCase() || $(rows.first()).text().toLowerCase();

      // Quota / Reservation Table
      if (headerText.includes('investor category') && (headerText.includes('qib') || headerText.includes('shares'))) {
        rows.each((_, r) => {
          const tds = $(r).find('td');
          if (tds.length >= 2) {
            const rawCat = $(tds[0]).text().trim().replace(/^[−-]\s*/, '');
            const catLower = rawCat.toLowerCase();
            if (!rawCat || catLower.includes('total') || catLower.includes('preferential')) return;

            const shares = $(tds[1]).text().trim();
            let pct = $(tds[2]).text().trim();
            if (!pct && tds.length >= 4) {
              pct = $(tds[3]).text().trim();
            }
            if (!pct && shares.includes('%')) {
              const m = shares.match(/(\d+(?:\.\d+)?%)/);
              if (m) pct = m[1];
            }

            const maxAllottees = tds.length >= 5 ? $(tds[4]).text().trim() : (tds.length >= 4 ? $(tds[3]).text().trim() : '');

            let eligibleLimit = 'Institutional / Anchor';
            let rules = 'Proportionate allocation per SEBI rules';
            let isShareholder = false;
            let isEmployee = false;

            if (catLower.includes('shareholder')) {
              isShareholder = true;
              details.hasShareholdersQuota = true;
              eligibleLimit = 'Up to ₹2,00,000 (Holding parent shares on record date)';
              rules = 'Golden Quota: Can apply in BOTH Retail & Shareholders Quota from same PAN';
            } else if (catLower.includes('retail')) {
              eligibleLimit = 'Up to ₹2,00,000';
              rules = 'Lottery draw (Min 1 lot per winning applicant)';
            } else if (catLower.includes('snii') || catLower.includes('s-hni') || catLower.includes('< ₹10l')) {
              eligibleLimit = '₹2,00,000 to ₹10,00,000';
              rules = 'Lottery draw (Min sHNI lot allocated)';
            } else if (catLower.includes('bnii') || catLower.includes('b-hni') || catLower.includes('> ₹10l')) {
              eligibleLimit = 'Above ₹10,00,000';
              rules = 'Proportionate allocation / Lottery';
            } else if (catLower.includes('employee')) {
              isEmployee = true;
              eligibleLimit = 'Eligible Employees';
              rules = 'Reserved quota with special employee discount';
            }

            details.quotas.push({
              category: rawCat,
              shares: shares || '--',
              percentage: pct || '--',
              maxAllottees: maxAllottees && maxAllottees !== 'NA' ? maxAllottees : '--',
              eligibleLimit,
              rules,
              isShareholder,
              isEmployee,
            });
          }
        });
      }

      // Financials Table
      else if (headerText.includes('period ended') || tableText.includes('profit after tax')) {
        const periods: string[] = [];
        const headerRow = $(tbl).find('tr').first();
        headerRow.find('th, td').each((cIdx, cell) => {
          if (cIdx > 0) periods.push($(cell).text().trim());
        });

        const metricsMap: Record<string, string[]> = {};
        rows.slice(1).each((_, r) => {
          const cells = $(r).find('th, td');
          const metricName = $(cells[0]).text().trim();
          if (metricName && cells.length > 1) {
            metricsMap[metricName] = [];
            cells.slice(1).each((_, c) => {
              metricsMap[metricName].push($(c).text().trim());
            });
          }
        });

        periods.forEach((p, pIdx) => {
          if (p && !p.toLowerCase().includes('amount in')) {
            details.financials.push({
              period: p,
              revenue: metricsMap['Total Income']?.[pIdx] || metricsMap['Total Revenue']?.[pIdx] || metricsMap['Revenue']?.[pIdx] || '--',
              pat: metricsMap['Profit After Tax']?.[pIdx] || '--',
              netWorth: metricsMap['NET Worth']?.[pIdx] || metricsMap['Net Worth']?.[pIdx] || '--',
              ebitda: metricsMap['EBITDA']?.[pIdx] || '--',
              borrowings: metricsMap['Total Borrowing']?.[pIdx] || metricsMap['Total Borrowings']?.[pIdx] || '--',
              assets: metricsMap['Assets']?.[pIdx] || '--'
            });
          }
        });
      }

      // Valuation Table (Pre / Post IPO)
      else if (headerText.includes('metric') && headerText.includes('pre ipo')) {
        rows.slice(1).each((_, r) => {
          const cells = $(r).find('th, td');
          if (cells.length >= 3) {
            const metric = $(cells[0]).text().trim();
            const pre = $(cells[1]).text().trim();
            const post = $(cells[2]).text().trim();
            details.valuation[metric] = { pre, post };
          }
        });
      }

      // Overview & Key Dates
      else {
        rows.each((_, r) => {
          const thText = $(r).find('th').text().trim().toLowerCase() || $(r).find('td:first-child').text().trim().toLowerCase();
          const tdText = $(r).find('td').last().text().trim();
          const link = $(r).find('a').attr('href');

          if (thText.includes('issue type')) details.issueType = tdText;
          else if (thText.includes('fresh issue')) details.freshIssue = tdText;
          else if (thText.includes('offer for sale')) details.ofs = tdText;
          else if (thText.includes('face value')) details.faceValue = tdText;
          else if (thText.includes('price band')) details.priceBand = tdText;
          else if (thText.includes('discount')) details.employeeDiscount = tdText;
          else if (thText.includes('registrar')) details.registrar = tdText;
          else if (thText.includes('lead manager')) details.leadManagers = tdText;
          else if (thText.includes('basis of allotment') || (thText.includes('allotment date') && !thText.includes('status'))) details.allotmentDate = tdText;
          else if (thText.includes('initiation of refunds') || thText.includes('refunds')) details.refundsDate = tdText;
          else if (thText.includes('credit of shares') || thText.includes('demat')) details.dematDate = tdText;
          else if (thText.includes('listing date') && !thText.includes('listing at')) details.listingDate = tdText;
          else if (thText.includes('allotment status') && link) details.allotmentUrl = link;
          
          else if (thText.includes('qib') && details.subsQib === '--') details.subsQib = tdText;
          else if ((thText.includes('nii') || thText.includes('hni')) && details.subsNii === '--') details.subsNii = tdText;
          else if (thText.includes('retail') && details.subsRetail === '--') details.subsRetail = tdText;
        });
      }
    });

    // 2. Fetch GMP History & Live Running Subscriptions from ipomaster.net detail page
    if (masterHomeRes && masterHomeRes.ok && ipoName) {
      try {
        const masterHtml = await masterHomeRes.text();
        const $m = cheerio.load(masterHtml);
        const cleanTarget = ipoName
          .replace(/\b(NSE|BSE|SME|IPO|InvIT|Limited|Ltd)\b/gi, '')
          .replace(/[^a-z0-9\s]/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();

        let matchedHref = '';
        $m('a').each((_, a) => {
          if (matchedHref) return;
          const linkText = $m(a).text().trim().toLowerCase();
          const href = $m(a).attr('href') || '';
          if (!href.includes('/ipo/')) return;
          if (
            linkText.includes(cleanTarget) ||
            cleanTarget.includes(linkText.replace(/\b(bse|nse|sme|ipo)\b/gi, '').trim()) ||
            (cleanTarget.split(' ')[0].length > 3 && linkText.includes(cleanTarget.split(' ')[0]))
          ) {
            matchedHref = href.startsWith('http') ? href : `https://ipomaster.net${href}`;
          }
        });

        if (matchedHref) {
          const detailRes = await fetch(matchedHref, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            cache: 'no-store',
          });
          if (detailRes.ok) {
            const $d = cheerio.load(await detailRes.text());
            $d('table').each((_, tbl) => {
              const hdrs = $d(tbl)
                .find('tr')
                .first()
                .find('th,td')
                .map((__, c) => $d(c).text().trim().toLowerCase())
                .get();

              // GMP History Table
              if (hdrs.some((h) => h.includes('date')) && hdrs.some((h) => h.includes('gmp'))) {
                const parsedHistory: any[] = [];
                $d(tbl)
                  .find('tr')
                  .slice(1)
                  .each((__, tr) => {
                    const cells = $d(tr).find('th,td');
                    if (cells.length >= 4) {
                      const dateStr = $d(cells[0]).text().trim();
                      const gmpRaw = $d(cells[1]).text().trim();
                      const changeStr = $d(cells[2]).text().trim();
                      const pctRaw = $d(cells[3]).text().trim();
                      const estListing = cells.length >= 5 ? $d(cells[4]).text().trim() : '--';
                      const estGain = cells.length >= 6 ? $d(cells[5]).text().trim() : '--';

                      const gmpNum = Number(gmpRaw.replace(/[^0-9.-]/g, '')) || 0;
                      const pctNum = Number(pctRaw.replace(/[^0-9.-]/g, '')) || 0;
                      if (dateStr) {
                        parsedHistory.push({
                          date: dateStr,
                          gmp: gmpNum,
                          gmpPct: pctNum,
                          change: changeStr || '0',
                          estListing,
                          estGain,
                        });
                      }
                    }
                  });
                if (parsedHistory.length > 0) {
                  details.gmpHistory = parsedHistory.reverse();
                }
              }

              // Subscription Table
              else if ($d(tbl).text().toLowerCase().includes('qib') && $d(tbl).text().toLowerCase().includes('retail')) {
                $d(tbl)
                  .find('tr')
                  .each((__, tr) => {
                    const label = $d(tr).find('th,td').first().text().trim().toLowerCase();
                    const val = $d(tr).find('td').last().text().trim();
                    if (!val) return;
                    if (label.includes('qib') && !label.includes('anchor')) details.subsQib = val;
                    else if ((label === 'nii' || label.includes('non-institutional') || label.includes('hni')) && !label.includes('snii') && !label.includes('bnii')) details.subsNii = val;
                    else if (label.includes('retail')) details.subsRetail = val;
                    else if (label.includes('total')) details.subsTotal = val;
                  });
              }
            });
          }
        }
      } catch (e) {
        console.error('ipomaster detail fetch error:', e);
      }
    }

    return NextResponse.json(details);

  } catch (error: any) {
    console.error("IPO Details API Error:", error);
    return NextResponse.json({ error: error.message || "Failed to fetch IPO details" }, { status: 500 });
  }
}

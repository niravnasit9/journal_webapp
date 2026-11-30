import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const url = searchParams.get('url');

    if (!url) {
      return NextResponse.json({ error: 'URL parameter is required' }, { status: 400 });
    }

    let targetUrl = url;
    if (targetUrl.includes('/gmp/')) {
      targetUrl = targetUrl.replace('/gmp/', '/ipo/');
    }

    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Accept': 'text/html'
      },
      cache: 'no-store'
    });
    
    if (!response.ok) {
      throw new Error(`Failed to fetch IPO details page: ${response.status}`);
    }
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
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

    return NextResponse.json(details);

  } catch (error: any) {
    console.error("IPO Details API Error:", error);
    return NextResponse.json({ error: error.message || "Failed to fetch IPO details" }, { status: 500 });
  }
}

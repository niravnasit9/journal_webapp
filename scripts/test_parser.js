const cheerio = require('cheerio');

async function testUrl(url) {
  console.log('\n=============================================');
  console.log('Testing URL:', url);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
  });
  const html = await res.text();
  const $ = cheerio.load(html);

  const result = {
    issueType: 'Book Build Issue',
    issueSize: '',
    freshIssue: '',
    ofs: '',
    faceValue: '₹10 Per Equity Share',
    priceBand: '',
    registrar: 'TBA',
    leadManagers: '',
    allotmentDate: 'TBA',
    refundsDate: 'TBA',
    dematDate: 'TBA',
    listingDate: 'TBA',
    allotmentUrl: '',
    quotas: [],
    financials: [],
    kpis: [],
    valuation: {},
    issueObjects: []
  };

  $('table').each((_, tbl) => {
    const rows = $(tbl).find('tr');
    const headerText = $(tbl).find('thead').text().toLowerCase() || $(rows.first()).text().toLowerCase();

    // 1. Quota / Reservation Table
    if (headerText.includes('investor category') || headerText.includes('shares') && headerText.includes('qib')) {
      rows.each((j, r) => {
        const tds = $(r).find('td');
        if (tds.length >= 2) {
          const cat = $(tds[0]).text().trim().replace(/^[−-]\s*/, '');
          const shares = $(tds[1]).text().trim();
          const pct = tds.length >= 3 ? $(tds[2]).text().trim() : '';
          const maxAllottees = tds.length >= 4 ? $(tds[3]).text().trim() : '';

          let percentage = pct;
          if (!percentage && shares.includes('%')) {
            const m = shares.match(/(\d+(?:\.\d+)?%)/);
            if (m) percentage = m[1];
          }

          result.quotas.push({
            category: cat,
            shares: shares.includes('%') ? 'Calculated on Issue' : shares,
            percentage: percentage || (cat.toLowerCase().includes('retail') ? '35%' : cat.toLowerCase().includes('qib') ? '50%' : '15%'),
            maxAllottees: maxAllottees && maxAllottees !== 'NA' ? maxAllottees : '--',
            eligibleLimit: cat.toLowerCase().includes('retail')
              ? 'Up to ₹2,00,000'
              : cat.toLowerCase().includes('snii') || cat.toLowerCase().includes('s-hni')
              ? '₹2,00,000 to ₹10,00,000'
              : cat.toLowerCase().includes('bnii') || cat.toLowerCase().includes('b-hni')
              ? 'Above ₹10,00,000'
              : 'Institutional / Anchor'
          });
        }
      });
    }

    // 2. Financials Table
    else if (headerText.includes('period ended') || $(tbl).text().toLowerCase().includes('profit after tax')) {
      const periods = [];
      const headerRow = $(tbl).find('tr').first();
      headerRow.find('th, td').each((cIdx, cell) => {
        if (cIdx > 0) periods.push($(cell).text().trim());
      });

      const metricsMap = {};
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
          result.financials.push({
            period: p,
            revenue: metricsMap['Total Income']?.[pIdx] || metricsMap['Revenue']?.[pIdx] || '--',
            pat: metricsMap['Profit After Tax']?.[pIdx] || '--',
            netWorth: metricsMap['NET Worth']?.[pIdx] || metricsMap['Net Worth']?.[pIdx] || '--',
            ebitda: metricsMap['EBITDA']?.[pIdx] || '--',
            borrowings: metricsMap['Total Borrowing']?.[pIdx] || metricsMap['Total Borrowings']?.[pIdx] || '--',
            assets: metricsMap['Assets']?.[pIdx] || '--'
          });
        }
      });
    }

    // 3. KPI Table
    else if (headerText.includes('kpi') || $(tbl).text().toLowerCase().includes('ronw') || $(tbl).text().toLowerCase().includes('roce')) {
      rows.slice(1).each((_, r) => {
        const cells = $(r).find('th, td');
        if (cells.length >= 2) {
          const kpi = $(cells[0]).text().trim();
          const val = $(cells[1]).text().trim();
          if (kpi && val) result.kpis.push({ kpi, value: val });
        }
      });
    }

    // 4. Valuation Table (Pre / Post IPO)
    else if (headerText.includes('metric') && headerText.includes('pre ipo')) {
      rows.slice(1).each((_, r) => {
        const cells = $(r).find('th, td');
        if (cells.length >= 3) {
          const metric = $(cells[0]).text().trim();
          const pre = $(cells[1]).text().trim();
          const post = $(cells[2]).text().trim();
          result.valuation[metric] = { pre, post };
        }
      });
    }

    // 5. Issue Objects
    else if (headerText.includes('issue objects') || headerText.includes('objects of the issue')) {
      rows.slice(1).each((_, r) => {
        const cells = $(r).find('td');
        if (cells.length >= 2) {
          const obj = $(cells[1]).text().trim();
          const amt = cells.length >= 3 ? $(cells[2]).text().trim() : '';
          if (obj && !obj.toLowerCase().includes('total')) {
            result.issueObjects.push({ object: obj, amount: amt ? `₹${amt} Cr` : '' });
          }
        }
      });
    }

    // 6. General Overview & Dates
    else {
      rows.each((_, r) => {
        const thText = $(r).find('th').text().trim().toLowerCase() || $(r).find('td:first-child').text().trim().toLowerCase();
        const tdText = $(r).find('td').last().text().trim();
        const link = $(r).find('a').attr('href');

        if (thText.includes('issue type')) result.issueType = tdText;
        else if (thText.includes('fresh issue')) result.freshIssue = tdText;
        else if (thText.includes('offer for sale')) result.ofs = tdText;
        else if (thText.includes('face value')) result.faceValue = tdText;
        else if (thText.includes('price band')) result.priceBand = tdText;
        else if (thText.includes('registrar')) result.registrar = tdText;
        else if (thText.includes('lead manager')) result.leadManagers = tdText;
        else if (thText.includes('basis of allotment') || (thText.includes('allotment date') && !thText.includes('status'))) result.allotmentDate = tdText;
        else if (thText.includes('initiation of refunds') || thText.includes('refunds')) result.refundsDate = tdText;
        else if (thText.includes('credit of shares') || thText.includes('demat')) result.dematDate = tdText;
        else if (thText.includes('listing date')) result.listingDate = tdText;
        else if (thText.includes('allotment status') && link) result.allotmentUrl = link;
      });
    }
  });

  console.log('Quotas:', JSON.stringify(result.quotas, null, 2));
  console.log('Financials count:', result.financials.length);
  console.log('KPIs:', JSON.stringify(result.kpis.slice(0, 4), null, 2));
  console.log('Valuation:', JSON.stringify(result.valuation, null, 2));
  console.log('Issue Objects:', result.issueObjects.length);
  console.log('Registrar:', result.registrar);
}

async function main() {
  await testUrl('https://www.investorgain.com/ipo/bls-polymers-ipo/1849/');
  await testUrl('https://www.investorgain.com/ipo/fusion-cx-ipo/1792/');
}

main().catch(console.error);

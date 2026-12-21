import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const [response, subResponse, listedResponse, listedSmeResponse, gmpMasterRes, gmpMarketRes] = await Promise.all([
      fetch('https://www.investorgain.com/report/live-ipo-gmp/331/', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store'
      }),
      fetch('https://www.investorgain.com/report/ipo-subscription-live/333/ipo/', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store'
      }),
      fetch('https://www.investorgain.com/report/ipo-gmp-performance-tracker/377/ipo/?year=2026', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store'
      }),
      fetch('https://www.investorgain.com/report/ipo-gmp-performance-tracker/377/sme/?year=2026', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store'
      }),
      fetch('https://ipomaster.net/', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store'
      }).catch(() => null),
      fetch('https://ipomarket.in/', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store'
      }).catch(() => null)
    ]);
    
    if (!response.ok) {
      throw new Error(`Scraper returned status ${response.status}`);
    }
    
    const html = await response.text();
    const subHtml = subResponse.ok ? await subResponse.text() : '';
    const listedHtml = listedResponse.ok ? await listedResponse.text() : '';
    const listedSmeHtml = listedSmeResponse.ok ? await listedSmeResponse.text() : '';
    const gmpMasterHtml = gmpMasterRes && gmpMasterRes.ok ? await gmpMasterRes.text() : '';
    const gmpMarketHtml = gmpMarketRes && gmpMarketRes.ok ? await gmpMarketRes.text() : '';
    
    const $ = cheerio.load(html);
    const $sub = cheerio.load(subHtml);
    const $listed = cheerio.load(listedHtml);
    const $listedSme = cheerio.load(listedSmeHtml);

    // Parse live ₹ GMP & Subs from ipomaster.net and ipomarket.in tables
    const liveGmpMap = new Map<string, { gmp: string; subs?: string }>();
    const parseGmpTables = (htmlStr: string) => {
      if (!htmlStr) return;
      const $g = cheerio.load(htmlStr);
      $g('table').each((_, tbl) => {
        const headers = $g(tbl).find('tr').first().find('th,td').map((__, c) => $g(c).text().trim().toLowerCase()).get();
        const gmpColIdx = headers.findIndex((h) => h.includes('gmp'));
        const subsColIdx = headers.findIndex((h) => h.includes('sub'));
        if (gmpColIdx === -1) return;

        $g(tbl).find('tbody tr, tr').slice(1).each((__, tr) => {
          const tds = $g(tr).find('th, td');
          if (tds.length <= gmpColIdx) return;
          const compRaw = $g(tds[0]).text().trim().replace(/\s+/g, ' ');
          const cleanComp = compRaw
            .replace(/\b(BSE|NSE|SME|IPO|Emerge|InvIT|Limited|Ltd)\b/gi, '')
            .replace(/&/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
          const gmpText = $g(tds[gmpColIdx]).text().trim().replace(/\s+/g, ' ');
          const subsText = subsColIdx >= 0 && tds.length > subsColIdx ? $g(tds[subsColIdx]).text().trim().replace(/\s+/g, ' ') : '';

          // Format "+₹92 +21.7%" / "-₹10 -5.2%" / "GMP ₹87 (+20.50%)" -> "+₹92 (+21.7%)"
          const cleanedGmp = gmpText.replace(/^GMP\s*/i, '').trim();
          const m = cleanedGmp.match(/([+-]?₹?\s*[0-9,]+(?:\.[0-9]+)?)\s*\(?([+-]?\d+(?:\.\d+)?%)\)?/);
          const formattedGmp = m ? `${m[1].replace(/\s+/g, '')} (${m[2]})` : cleanedGmp;

          if (
            cleanComp &&
            formattedGmp &&
            !formattedGmp.includes('--') &&
            !/^\d{1,2}\s+[a-z]{3}/i.test(cleanComp) &&
            !liveGmpMap.has(cleanComp)
          ) {
            liveGmpMap.set(cleanComp, {
              gmp: formattedGmp,
              subs: subsText && subsText !== '-' && subsText !== '--' && subsText !== '—' ? subsText : undefined,
            });
          }
        });
      });
    };
    parseGmpTables(gmpMasterHtml);
    parseGmpTables(gmpMarketHtml);

    const subData = new Map();
    $sub('table tbody tr').each((_, el) => {
      const cols = $sub(el).find('td');
      if (cols.length >= 7) {
        let nameRaw = $sub(cols[0]).text().replace(/IPOGMP.*$/g, '').trim();
        nameRaw = nameRaw.replace(/(NSE|BSE|SME)/gi, '').trim();
        subData.set(nameRaw.toLowerCase(), {
          qib: $sub(cols[2]).text().trim(),
          nii: $sub(cols[5]).text().trim(),
          retail: $sub(cols[6]).text().trim()
        });
      }
    });

    const headerTexts = $('table thead th').map((_, th) => $(th).text().trim().toLowerCase()).get();
    const isNewLayout = headerTexts.some((h) => h.includes('rating')) || !headerTexts.some((h) => h.includes('gmp'));

    const mappedIpos: any[] = [];
    $('table tbody tr').each((i, el) => {
      // Pull up to 50 IPOs
      if (i > 50) return;
      
      const cols = $(el).find('td');
      if (cols.length >= 8) {
        const anchorEl = $(cols[0]).find('a').first();
        let rawFullText = $(cols[0]).text().trim();
        let nameRaw = (anchorEl.length ? anchorEl.text().trim() : rawFullText)
          .replace(/\[email\s*protected\]/gi, '')
          .replace(/\([0-9.%+-]+\)/g, '')
          .trim();
        let detailUrl = anchorEl.attr('href') || '';
        
        // Check if SME
        const isSME = rawFullText.includes('SME');
        
        // Determine status from suffix
        let status = 'Upcoming';
        if (rawFullText.includes('IPOCAllotted')) status = 'Allotment Out';
        else if (rawFullText.includes('IPOC')) status = 'Allotment Awaited';
        else if (rawFullText.includes('IPOU')) status = 'Upcoming';
        else if (rawFullText.includes('IPO')) status = 'Live';
        
        // Clean up name suffixes and any trailing single-letter status badge (O / T / U / C)
        nameRaw = nameRaw
          .replace(/IPOCAllotted|IPOC|IPOU|IPO/gi, '')
          .replace(/\s+(?:O|T|U|C)$/i, '')
          .trim();
        const cleanForSub = nameRaw.replace(/(NSE|BSE|SME)/gi, '').trim().toLowerCase();
        
        let subInfo;
        for (const [subName, info] of subData.entries()) {
          if (cleanForSub.includes(subName) || subName.includes(cleanForSub)) {
            subInfo = info;
            break;
          }
        }

        
        let gmpRaw = $(cols[1]).text().trim();
        let gmp = '₹0 (0%)';
        if (gmpRaw && !gmpRaw.includes('--') && !gmpRaw.includes('🔥')) {
          gmp = gmpRaw.includes(')') ? gmpRaw.substring(0, gmpRaw.indexOf(')') + 1).trim() : gmpRaw;
        }

        const subIdx = isNewLayout ? 2 : 3;
        const priceIdx = isNewLayout ? 3 : 4;
        const sizeIdx = isNewLayout ? 4 : 5;
        const lotIdx = isNewLayout ? 5 : 6;
        const openIdx = isNewLayout ? 6 : 7;
        const closeIdx = isNewLayout ? 7 : 8;
        const boaIdx = isNewLayout ? 8 : 9;
        const listIdx = isNewLayout ? 9 : 10;

        let subs = $(cols[subIdx]).text().trim();
        if (subs === '' || subs === '-') subs = '0.00x';

        // Prefer real ₹ GMP (%) & live Subs from ipomaster.net when matched
        const normName = nameRaw.replace(/\b(NSE|BSE|SME|IPO|InvIT|Limited|Ltd)\b/gi, '').replace(/[^a-z0-9\s]/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        for (const [keyName, val] of liveGmpMap.entries()) {
          if (normName && keyName && (keyName.includes(normName) || normName.includes(keyName) || (normName.split(' ')[0].length > 3 && keyName.startsWith(normName.split(' ')[0])))) {
            gmp = val.gmp;
            if (val.subs && (subs === '0.00x' || subs === '-')) {
              subs = val.subs;
            }
            break;
          }
        }
        
        let priceStr = $(cols[priceIdx]).text().trim();
        let issueSize = $(cols[sizeIdx]).text().trim();
        let lotSize = parseInt($(cols[lotIdx]).text().replace(/,/g, '')) || 1;
        
        // Parse prices to calculate min amount (Price might be range like "140-148")
        let maxPrice = priceStr;
        if (priceStr.includes('-')) {
          maxPrice = priceStr.split('-')[1].trim();
        }
        let minAmount = (parseInt(maxPrice.replace(/[^\d]/g, '')) || 0) * lotSize;
        
        let openDateRaw = $(cols[openIdx]).text().trim().split('GMP')[0].trim();
        let closeDateRaw = $(cols[closeIdx]).text().trim().split('GMP')[0].trim();
        let boaDateRaw = $(cols[boaIdx]).text().trim().split('GMP')[0].trim();
        let listDateRaw = $(cols[listIdx]).text().trim().split('GMP')[0].trim();
        
        let openDate = openDateRaw && openDateRaw !== '--' ? `${openDateRaw}-${new Date().getFullYear()}` : 'TBA';
        let closeDate = closeDateRaw && closeDateRaw !== '--' ? `${closeDateRaw}-${new Date().getFullYear()}` : 'TBA';
        let allotmentDate = boaDateRaw && boaDateRaw !== '--' ? `${boaDateRaw}-${new Date().getFullYear()}` : 'TBA';
        let listingDate = listDateRaw && listDateRaw !== '--' ? `${listDateRaw}-${new Date().getFullYear()}` : 'TBA';
        
        if (openDate !== 'TBA' && closeDate !== 'TBA') {
          try {
            const nowMs = Date.now();
            const openMs = new Date(openDate + " 10:00:00 GMT+0530").getTime();
            const closeMs = new Date(closeDate + " 17:00:00 GMT+0530").getTime();
            const listMs = listingDate !== 'TBA' ? new Date(listingDate + " 10:00:00 GMT+0530").getTime() : null;

            const istDateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
            const todayIst = istDateFmt.format(new Date(nowMs));
            const closeIst = Number.isFinite(closeMs) ? istDateFmt.format(new Date(closeMs)) : "";

            if (listMs && Number.isFinite(listMs) && nowMs >= listMs) {
               status = 'Listed';
            } else if (status === 'Allotment Out') {
               // Preserve 'Allotment Out'
            } else if (Number.isFinite(openMs) && nowMs < openMs) {
               status = 'Upcoming';
            } else if (Number.isFinite(openMs) && Number.isFinite(closeMs) && nowMs >= openMs && nowMs < closeMs) {
               // Still open until 5:00 PM IST on closing day
               status = todayIst === closeIst ? 'Closing Today' : 'Live';
            } else if (Number.isFinite(closeMs) && nowMs >= closeMs) {
               // Only show Closed / Allotment Awaited after 5:00 PM IST
               status = status === 'Allotment Awaited' ? 'Allotment Awaited' : 'Closed';
            }
          } catch (e) {
            console.error("Date parsing error", e);
          }
        }
        
        if (!nameRaw) return;
        
        mappedIpos.push({
          symbol: nameRaw.toUpperCase().substring(0, 10).replace(/\s+/g, '_') + '.NS',
          name: nameRaw,
          date: openDate,
          closeDate: closeDate,
          priceRange: `₹${priceStr}`,
          minLot: lotSize,
          minAmount: minAmount,
          issueSize: issueSize,
          subs: subs,
          subsQib: subInfo && subInfo.qib !== '0.00' ? subInfo.qib + 'x' : '--',
          subsNii: subInfo && subInfo.nii !== '0.00' ? subInfo.nii + 'x' : '--',
          subsRetail: subInfo && subInfo.retail !== '0.00' ? subInfo.retail + 'x' : '--',
          status: status,
          gmp: gmp,
          allotmentDate: allotmentDate,
          listingDate: listingDate,
          exchange: isSME ? 'SME' : 'NSE/BSE',
          detailUrl: detailUrl.startsWith('/') ? `https://www.investorgain.com${detailUrl}` : detailUrl
        });
      }
    });

    try {
      const listedUrl = 'https://www.investorgain.com/report/ipo-gmp-performance-tracker/377/ipo/?year=2026';
      const listedResponse = await fetch(listedUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          'Accept': 'text/html'
        },
        cache: 'no-store'
      });
      
      if (listedResponse.ok) {
        const listedHtml = await listedResponse.text();
        const $listed = cheerio.load(listedHtml);
        
        $listed('table tbody tr').each((i, el) => {
          const cols = $listed(el).find('td');
          if (cols.length >= 11) {
            const rawName = $listed(cols[0]).text().trim();
            const cleanName = rawName.replace(/(NSE|BSE)/gi, '').replace(/\[email protected\]/gi, '').replace(/\([0-9.%+-]+\)/g, '').trim() || rawName;
            let detailUrl = $listed(cols[0]).find('a').attr('href') || '';
            
            // Skip the header-like row "NSE" or "BSE"
            if (cleanName === 'NSE' || cleanName === 'BSE' || cleanName === '') return;
            
            mappedIpos.push({
              name: cleanName,
              symbol: $listed(cols[1]).text().trim() || cleanName.toUpperCase().substring(0, 10).replace(/\s+/g, '_') + '.NS',
              date: $listed(cols[2]).text().trim(),
              closeDate: $listed(cols[2]).text().trim(),
              issueSize: $listed(cols[3]).text().trim(),
              subs: $listed(cols[4]).text().trim(),
              gmp: $listed(cols[5]).text().trim(),
              priceRange: $listed(cols[6]).text().trim(),
              estListingPrice: $listed(cols[7]).text().trim(),
              actualListingPrice: $listed(cols[8]).text().trim(),
              listingDayClose: $listed(cols[9]).text().trim(),
              currentLtp: $listed(cols[10]).text().trim(),
              status: 'Listed',
              exchange: 'NSE/BSE',
              allotmentDate: 'TBA',
              listingDate: $listed(cols[2]).text().trim(),
              minLot: 1, 
              minAmount: parseInt($listed(cols[6]).text().replace(/[^\d]/g, '')) || 0,
              detailUrl: detailUrl.startsWith('/') ? `https://www.investorgain.com${detailUrl}` : detailUrl
            });
          }
        });

        // Add SME listed IPOs
        $listedSme('table tbody tr').each((i, el) => {
          const cols = $listedSme(el).find('td');
          if (cols.length >= 11) {
            const rawName = $listedSme(cols[0]).text().trim();
            const cleanName = rawName.replace(/(NSE|BSE)/gi, '').replace(/\[email protected\]/gi, '').replace(/\([0-9.%+-]+\)/g, '').trim() || rawName;
            let detailUrl = $listedSme(cols[0]).find('a').attr('href') || '';
            
            // Skip the header-like row "NSE" or "BSE"
            if (cleanName === 'NSE' || cleanName === 'BSE' || cleanName === '') return;
            
            mappedIpos.push({
              name: cleanName,
              symbol: $listedSme(cols[1]).text().trim() || cleanName.toUpperCase().substring(0, 10).replace(/\s+/g, '_') + '.NS',
              date: $listedSme(cols[2]).text().trim(),
              closeDate: $listedSme(cols[2]).text().trim(),
              issueSize: $listedSme(cols[3]).text().trim(),
              subs: $listedSme(cols[4]).text().trim(),
              gmp: $listedSme(cols[5]).text().trim(),
              priceRange: $listedSme(cols[6]).text().trim(),
              estListingPrice: $listedSme(cols[7]).text().trim(),
              actualListingPrice: $listedSme(cols[8]).text().trim(),
              listingDayClose: $listedSme(cols[9]).text().trim(),
              currentLtp: $listedSme(cols[10]).text().trim(),
              status: 'Listed',
              exchange: 'SME',
              allotmentDate: 'TBA',
              listingDate: $listedSme(cols[2]).text().trim(),
              minLot: 1, 
              minAmount: parseInt($listedSme(cols[6]).text().replace(/[^\d]/g, '')) || 0,
              detailUrl: detailUrl.startsWith('/') ? `https://www.investorgain.com${detailUrl}` : detailUrl
            });
          }
        });
      }
    } catch (err) {
      console.error('Failed to fetch listed IPOs', err);
    }

    // Sort so most recent / upcoming are at the top (Ascending by Date, with TBA at bottom)
    mappedIpos.sort((a, b) => {
      if (a.date === 'TBA') return 1;
      if (b.date === 'TBA') return -1;
      return new Date(a.date).getTime() - new Date(b.date).getTime();
    });

    // Remove duplicates (e.g. if an IPO is both in upcoming and listed tables)
    // Priority to the one with actualListingPrice (which comes from the listed tables)
    const uniqueMap = new Map();
    for (const ipo of mappedIpos) {
       const key = ipo.symbol;
       if (uniqueMap.has(key)) {
           const existing = uniqueMap.get(key);
           if (ipo.actualListingPrice && !existing.actualListingPrice) {
               uniqueMap.set(key, ipo);
           }
       } else {
           uniqueMap.set(key, ipo);
       }
    }
    const finalIpos = Array.from(uniqueMap.values());

    return NextResponse.json(finalIpos);
    
  } catch (error: any) {
    console.error("IPO API Error:", error);
    return NextResponse.json({ error: error.message || "Failed to fetch IPOs" }, { status: 500 });
  }
}

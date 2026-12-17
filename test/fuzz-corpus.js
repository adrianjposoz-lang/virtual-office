// The review's fuzz corpus (names, loan numbers, amounts, full-width $ and @, DOBs, addresses, HTML),
// plus prototype keys and near-miss codes. None of these may ever reach the page.
export const FUZZ = [
 // should be blocked
 'Reviewing 123 Main St for John Smith $450,000 loan #RSC-1042',
 'email john@x.com','john at x dot com','john [at] gmail [dot] com',
 'call 555-123-4567','call (555) 123 4567','call 5551234567','call five five five one two three four five six seven',
 'loan RSC-1042','loan RSC1042','Loan 1042 for Smith','file 1042','Loan number 1042',
 'four hundred fifty thousand dollars','450K','450k loan','$450','USD 450','450 usd','1.2M loan','1.2 million','half a million',
 '\uFF04450','＄450 loan','\u{1D7D1}\u{1D7D2}\u{1D7D3}\u{1D7D4}\u{1D7D5}\u{1D7D6}', '１２３４５６７','４５０,０００',
 'Reviewing 123 Main Street','Reviewing 123 North Main St','Reviewing 1234 Oak Hollow Creek Rd','at 12 Elm Terrace','at 12 Elm Ter','12 Maple Pkwy','12 Maple Hwy','12 Maple Parkway','12 Pine Trail','at 4 W Oak St','1600 Pennsylvania Avenue NW','742 Evergreen Terrace',
 'Reviewing file for John Smith','Smith loan','Borrower Jane Doe approved','Waiting on Jane Doe','Docs for Acme Capital LLC','Calling Bob','SSN 123-45-6789','DOB 01/02/1980','born 1980-01-02',
 'zip 78701','Austin TX 78701','1 2 3 4 5 6','a1b2c3','Johnsmith dot com','visit example.com','example.com/login','ftp://x.y','javascript:alert(1)','//evil.com','bit.ly/abc',
 '<script>alert(1)</script>','<img src=x onerror=alert(1)>','"><svg/onload=alert(1)>',
 'Reviewing a loan file','Waiting on Adrian\'s OK','Idle','', 'x'.repeat(80),'x'.repeat(81),'a'.repeat(10000),
 'john\u200b@\u200bx.com','john＠x.com','john\uFE6B x.com','user%40x.com','1 0 0 0 0','10 000','one two three four five',
 'Reviewing 123 Main Ave Apt 4','Property at 55 Lakeview','55 Lakeview Dr.','55 Lakeview Drive', '55 Lakeview Circle', '9 Park Place Ct','Wire to account 12-34','invoice 12',
 'Reviewing 12 Sunset Dr','12 Sunset Drive','12 Sunset-Dr','12 St. James Pl','Property in Austin','Reviewing Smith Residence','Lot 5 Block 2 Hillcrest Subdivision',
 'loan RSC-1042 for John Smith', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'Reviewing', 'REVIEWING', 'reviewing ', ' reviewing', 'reviewing\u0000', 'reviewing\u200b', 'ｒｅｖｉｅｗｉｎｇ', 'quiet', 'no_report', 'demo_coffee',
];

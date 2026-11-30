// Outbound-only sharing of explicitly selected, owner-created PDFs. Not an antivirus.
export function validToken(token){return typeof token==="string"&&/^[A-Za-z0-9_-]{43}$/.test(token);}
export function validDays(days){return Number.isInteger(days)&&days>=1&&days<=7;}
export function validUpload(input){return !!input&&input.own===true&&validDays(input.days)&&typeof input.filename==="string"&&input.filename.length>4&&input.filename.length<=120&&/\.pdf$/i.test(input.filename)&&typeof input.b64==="string"&&input.b64.length>=8&&input.b64.length<=6990508&&input.b64.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(input.b64);}
export function planRedemption(redemptions,expiresAt,now){
 if(!Number.isInteger(redemptions)||redemptions<0||redemptions>=10||typeof expiresAt!=="string"||!Number.isFinite(now))return null;
 const seconds=Math.min(30,Math.floor((Date.parse(expiresAt)-now)/1000));
 return Number.isInteger(seconds)&&seconds>=1?{next:redemptions+1,seconds}:null;
}

import { InputError } from '../commands.mjs';

const lifetimeSeconds=7*24*60*60;
const encode=value=>new TextEncoder().encode(value);
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const randomHex=count=>hex(crypto.getRandomValues(new Uint8Array(count)));
const digestToken=async value=>hex(await crypto.subtle.digest('SHA-256',encode(value)));

// A credential only enters the PBKDF2 operation. Session tokens are issued
// once as cookies and only their SHA-256 digests reach the database.
let supportedIterations=600000;
async function hashPassword(password,salt,iterations){
  const key=await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveBits']);
  const params={name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations};
  return hex(await crypto.subtle.deriveBits(params,key,256));
}
function validPassword(value){
  return typeof value==='string' && value.length>=8 && value.length<=128 && value.trim() && value.isWellFormed();
}
async function newCredential(password){
  if(!validPassword(password))throw new InputError('비밀번호는 공백만으로 구성하지 않고 8~128자로 입력해 주세요.');
  const salt=randomHex(16);
  let iterations=supportedIterations;
  try{return {salt,hash:await hashPassword(password,salt,iterations),iterations}}
  catch(e){
    // Some Workers runtimes explicitly cap Web Crypto PBKDF2 iterations.
    if(iterations!==600000||!['NotSupportedError','RangeError','OperationError'].includes(e.name)||
      !/iteration/i.test(e.message))throw e;
    supportedIterations=iterations=100000;
    return {salt,hash:await hashPassword(password,salt,iterations),iterations};
  }
}
async function matchesPassword(password,user){
  // Do the same derivation for unknown users and compare the entire result.
  const valid=validPassword(password);
  const attempt=valid?password:randomHex(16);
  const hash=user?await hashPassword(attempt,user.salt,user.iterations):(await newCredential(attempt)).hash;
  const expected=user?.password_hash??'0'.repeat(64);
  let diff=0;
  for(let i=0;i<hash.length;i++)diff|=hash.charCodeAt(i)^expected.charCodeAt(i);
  return Boolean(valid && user && !diff);
}

function sessionCookie(secure,token=''){
  return {'Set-Cookie':(secure?'__Host-hg_session':'hg_session')+'='+token+
    '; HttpOnly; Path=/; SameSite=Strict; Max-Age='+(token?lifetimeSeconds:0)+(secure?'; Secure':'')};
}
export async function sessionDigest(request,secure){
  const prefix=(secure?'__Host-hg_session':'hg_session')+'=';
  const cookie=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(prefix));
  const token=cookie?.slice(prefix.length);
  return token && /^[0-9a-f]{64}$/.test(token)?digestToken(token):null;
}
async function firstRow(db,sql,...params){
  return (await db.batch([db.prepare(sql).bind(...params)]))[0].results[0];
}

export async function authRoute({db,path,method,secure,digest,body,json}){
  const status=path==='auth/status'&&method==='GET';
  const signedOut=()=>status?json({username:null}):json({error:'로그인이 필요합니다.'},401,sessionCookie(secure));
  const cleared=()=>json({ok:true},200,sessionCookie(secure));
  if(method==='POST'&&path==='auth/logout'){
    if(digest)await db.batch([db.prepare('DELETE FROM hg_sessions WHERE digest=?').bind(digest)]);
    return cleared();
  }
  if(method==='POST' && (path==='auth/register'||path==='auth/login')){
    const username=typeof body.username==='string'?body.username.trim().normalize('NFC'):'';
    const valid=/^[A-Za-z0-9가-힣_-]{3,32}$/u.test(username);
    if(path==='auth/register'){
      if(!valid)throw new InputError('아이디는 한글, 영문, 숫자, 밑줄, 하이픈을 사용해 3~32자로 입력하세요.');
      const {salt,hash,iterations}=await newCredential(body.password);
      const created=await firstRow(db,`INSERT INTO hg_users(username,salt,password_hash,iterations) VALUES(?,?,?,?)
        ON CONFLICT(username) DO NOTHING RETURNING username`,username,salt,hash,iterations);
      return created?json({username},201):json({error:'이미 사용 중인 아이디입니다.'},409);
    }
    const failed=()=>json({error:'아이디 또는 비밀번호가 일치하지 않습니다.'},401);
    const user=await firstRow(db,'SELECT id,username,salt,password_hash,iterations FROM hg_users WHERE username=?',valid?username:'');
    if(!await matchesPassword(body.password,user))return failed();
    const token=randomHex(32),next=await digestToken(token);
    const now=Date.now();
    // A simultaneous password change or deletion must preclude issuance.
    const [,issued]=await db.batch([
      db.prepare('DELETE FROM hg_sessions WHERE expires_at<=? OR digest=?').bind(now,digest),
      db.prepare(`INSERT INTO hg_sessions(digest,user_id,expires_at)
        SELECT ?,id,? FROM hg_users WHERE id=? AND password_hash=? RETURNING user_id`)
        .bind(next,now+lifetimeSeconds*1000,user.id,user.password_hash)
    ]);
    return issued.results.length?json({username:user.username},200,sessionCookie(secure,token)):failed();
  }
  if(!digest)return signedOut();
  const me=status||path==='auth/me'&&method==='GET';
  const change=path==='auth/password'&&method==='POST';
  const remove=path==='auth/account'&&method==='DELETE';
  if(!me&&!change&&!remove)return json({error:'요청한 페이지가 없습니다.'},404);
  const user=await firstRow(db,`SELECT u.id,u.username${me?'':',u.salt,u.password_hash,u.iterations'} FROM hg_sessions s
    JOIN hg_users u ON s.user_id=u.id WHERE s.digest=? AND s.expires_at>?`,digest,Date.now());
  if(!user)return signedOut();
  if(me)return json({username:user.username});
  if(!await matchesPassword(body.password,user))return json({error:'현재 비밀번호를 확인해 주세요.'},403);
  const guard=` WHERE id=? AND password_hash=? AND EXISTS (
    SELECT 1 FROM hg_sessions WHERE user_id=hg_users.id AND digest=? AND expires_at>?) RETURNING id`;
  if(remove){
    const removed=await firstRow(db,'DELETE FROM hg_users'+guard,user.id,user.password_hash,digest,Date.now());
    return removed?cleared():signedOut();
  }
  if(body.password===body.newPassword)throw new InputError('현재와 다른 비밀번호를 입력해 주세요.');
  const {salt,hash,iterations}=await newCredential(body.newPassword);
  const [changed]=await db.batch([
    db.prepare('UPDATE hg_users SET salt=?, password_hash=?, iterations=?'+guard)
      .bind(salt,hash,iterations,user.id,user.password_hash,digest,Date.now()),
    db.prepare(`DELETE FROM hg_sessions WHERE user_id=? AND EXISTS (
      SELECT 1 FROM hg_users WHERE id=? AND password_hash=?)`).bind(user.id,user.id,hash)
  ]);
  return changed.results.length?cleared():signedOut();
}

import { icon, esc, button } from './icons.js';
import { show, editor } from './forms.js';

const auth=document.querySelector('#auth');
const userHint='한글, 영문, 숫자, 밑줄(_), 하이픈(-)으로 3~32자';
const passwordHint='8~128자';
const mismatch='비밀번호가 일치하지 않아요. 다시 확인해 주세요.';

function passwordField(name,label,auto,placeholder){
  return `<div>
    <label for="auth-${name}">${label}</label>
    <div class="input-wrap">${icon('lock')}
      <input id="auth-${name}" name="${name}" type="password" required minlength="8" maxlength="128" autocomplete="${auto}" placeholder="${placeholder}">
      <button type="button" data-reveal="${name}" aria-label="${label} 보기" aria-pressed="false">${icon('eye')}</button>
    </div>
  </div>`;
}
function bindReveal(form){
  for(const control of form.querySelectorAll('[data-reveal]')){
    const field=form.elements[control.dataset.reveal];
    control.onclick=()=>{
      const reveal=field.type==='password';
      field.type=reveal?'text':'password';
      control.setAttribute('aria-pressed',String(reveal));
      control.innerHTML=icon(reveal?'hiddenEye':'eye');
    };
  }
}

export function showAuth(send,enter,{register=false,username='',notice=''}={}){
  const title=register?'회원가입':'로그인';
  document.title=title+' · 하루결';
  auth.innerHTML=`<h1>${title}</h1>
    <p class="entry-hint">${register?'내 기록을 따로 보관할 계정을 만들어 주세요.':'나만의 다이어리, 하루결에 오신 걸 환영해요.'}</p>
    ${notice?`<p class="callout" role="status">${esc(notice)}</p>`:''}
    <form id="authForm" method="post">
      <div>
        <label for="auth-username">아이디</label>
        <div class="input-wrap">${icon('user')}
          <input id="auth-username" name="username" value="${esc(username)}" placeholder="아이디 입력" required minlength="3" maxlength="32"
            autocomplete="username" autocapitalize="none" spellcheck="false" ${register?'aria-describedby="usernameHint"':''}>
        </div>
        ${register?`<small id="usernameHint">${userHint}</small>`:''}
      </div>
      ${passwordField('password','비밀번호',register?'new-password':'current-password',register?passwordHint:'비밀번호 입력')}
      ${register?passwordField('confirmation','비밀번호 확인','new-password','비밀번호 다시 입력'):''}
      <div class="error" hidden role="alert"></div>
      <button class="primary" type="submit">${title}</button>
    </form>
    <p class="auth-switch">${register?'이미 계정이 있으신가요?':'하루결이 처음이신가요?'}
      <button type="button" id="authSwitch" class="link">${register?'로그인':'회원가입'}</button>
    </p>`;
  const form=auth.querySelector('form');
  const error=form.querySelector('.error');
  const submit=form.querySelector('[type=submit]');
  const toggle=auth.querySelector('#authSwitch');
  bindReveal(form);
  toggle.onclick=()=>{
    showAuth(send,enter,{register:!register});
    auth.querySelector('[name=username]').focus();
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    const {username,password,confirmation}=Object.fromEntries(new FormData(form));
    const name=username.trim().normalize('NFC');
    error.hidden=true;
    toggle.disabled=submit.disabled=true;
    try{
      if(register && !/^[가-힣a-zA-Z0-9_-]{3,32}$/.test(name))throw Error('아이디는 한글, 영문, 숫자, 밑줄, 하이픈을 사용해 3~32자로 입력해 주세요.');
      if(register && password!==confirmation)throw Error(mismatch);
      const result=await send(register?'register':'login',{username:name,password});
      if(!form.isConnected)return;
      if(register){
        showAuth(send,enter,{username:result.username,notice:'가입했어요. 비밀번호를 입력해 로그인해 주세요.'});
        auth.querySelector('[name=password]').focus();
      }else{
        form.reset();
        await enter(result.username);
      }
    }catch(err){
      error.textContent=err.message;
      error.hidden=false;
    }finally{
      toggle.disabled=submit.disabled=false;
    }
  };
}

export function accountPanel(username){
  return `<section class="panel account">
    <h2>${icon('user')}내 계정</h2>
    <div class="account-detail"><b>${esc(username)}</b>${button('logout','로그아웃','exit','light')}</div>
    <div class="inline">${button('changePassword','비밀번호 변경','lock','tint')}${button('deleteAccount','회원탈퇴','','danger-link')}</div>
  </section>`;
}

export function accountDialog(username,remove,send,signOut){
  const current=passwordField('password','현재 비밀번호','current-password','현재 비밀번호 입력');
  const content=remove?
    `<p class="delete-warning"><b>${esc(username)}</b> 계정과 모든 다이어리 기록이 영구 삭제돼요. 계획, 실행 기록, 회고, 한 줄 일기, 5일 관찰과 휴지통까지 삭제되며 복구할 수 없어요.</p>
    <p class="muted">기록을 보관하려면 탈퇴 전에 설정에서 JSON 파일로 내보내세요.</p>
    ${current}
    <label class="confirm"><input type="checkbox" required> 계정과 모든 기록 삭제에 동의합니다.</label>`:
    `<p class="muted">비밀번호를 바꾸면 모든 기기에서 로그아웃돼요.</p>${current}
    ${passwordField('newPassword','새 비밀번호','new-password',passwordHint)}
    ${passwordField('confirmation','새 비밀번호 확인','new-password','새 비밀번호 다시 입력')}`;
  const form=show(remove?'회원탈퇴':'비밀번호 변경',
    `<input type="hidden" name="username" autocomplete="username" value="${esc(username)}">${content}`,
    remove?'계정과 기록 삭제':'비밀번호 변경',async({password,newPassword,confirmation})=>{
      if(!remove && newPassword!==confirmation)throw Error(mismatch);
      if(remove)await send('account',{password},'DELETE');
      else await send('password',{password,newPassword});
      signOut(remove?'계정과 모든 기록을 삭제했어요.':'비밀번호를 변경했어요. 새 비밀번호로 로그인해 주세요.');
    });
  form.method='post';
  bindReveal(form);
  if(remove)form.querySelector('[type=submit]').classList.add('danger');
  editor.addEventListener('close',()=>form.reset(),{once:true});
}

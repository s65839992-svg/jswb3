const main=document.querySelector("main"),statusLine=document.querySelector("[role=status]");
function show(mode,secret){
  main.replaceChildren();
  const text=document.createElement("p");
  text.textContent={setup:"首次绑定。请设置独立密码，长度 12 至 128 位。",confirm:"将下方设置密钥手动添加到本人验证器，选择基于时间。请勿截图或分享。10 分钟内输入验证码。",login:"请输入本人密码及最新的 6 位动态验证码。首次绑定后请等待下一组验证码。",signed:"身份验证成功。当前仅开放管理员身份核验，阶段切换未启用。"}[mode];
  main.append(text);
  if(secret){const value=document.createElement("code");value.textContent=secret;main.append(value);}
  const form=document.createElement("form");
  for(const field of mode==="signed"?[]:mode==="setup"?["password"]:mode==="confirm"?["code"]:["password","code"]){
    const input=document.createElement("input");
    input.name=field;input.required=true;input.type="password";
    input.placeholder=field==="code"?"动态验证码":"密码";
    input.autocomplete=field==="code"?"one-time-code":mode==="setup"?"new-password":"current-password";
    if(field==="code"){input.inputMode="numeric";input.pattern="[0-9]{6}"}else{input.minLength=12;input.maxLength=128}
    form.append(input);
  }
  const button=document.createElement("button");
  button.textContent={setup:"开始绑定",confirm:"确认绑定",login:"登录",signed:"退出后台"}[mode];
  form.append(button);main.append(form);
  form.onsubmit=async event=>{
    event.preventDefault();button.disabled=true;statusLine.textContent="";
    try{
      const response=await fetch("/"+(mode==="signed"?"logout":mode),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(form))),redirect:"error"});
      if(!response.ok){statusLine.textContent=response.status===429?"请求频繁，请稍后再试。":"验证失败，请核对凭据和登录状态。";return}
      const data=await response.json();
      if(mode==="setup")show("confirm",data.secret);
      else if(mode==="signed")location.replace("/cdn-cgi/access/logout");
      else location.reload();
    }catch{statusLine.textContent="请求未完成，请刷新后核对状态。"}finally{button.disabled=false}
  };
}
show(main.dataset.mode);

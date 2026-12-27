import { logo } from "../ui/logo.js";
import { escape } from "../ui/markup.js";
import { messages, descriptions } from "./messages.js";

const site = "https://jswb3-staging.bitmorgan.workers.dev";
const brand = "JSwb3";
const logoId = "jswb3-logo";
const address = from => (from.match(/<([^<>]+)>\s*$/)?.[1] || from).trim();

function render(from, { subject, title, intro, translation, reference, action, url, code, english }) {
  const t = (zh,en) => english ? en : zh;
  const language = `lang="${t("zh-CN","en")}" dir="ltr"`;
  const greeting = t("你好，","Hello,");
  const signature = t("JSwb3 团队","The JSwb3 team");
  const note = code
    ? t("请勿向任何人透露验证码。如非本人操作，请忽略此邮件。","Never share this code. If you did not request it, ignore this email.")
    : "预发环境 · 仅限测试资金 / Test funds only";
  const footer = t("此邮件由系统自动发送，请勿直接回复。","This is an automated message. Please do not reply.");
  const text = [brand,title,greeting,intro,code,translation,reference,url && action+"\n"+url,note,signature,footer].filter(Boolean).join("\n\n");
  const html = `<!doctype html>
<html ${language}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(subject)}</title>
<style>@media only screen and (max-width:480px){.outer{padding:12px 8px!important}.body{padding:24px 20px!important}.header{padding:24px 16px!important}.title{font-size:21px!important}.otp{font-size:29px!important;letter-spacing:5px!important}}</style></head>
<body style="margin:0;background:#f2f4f8;color:#17233b;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif">
<div ${language} style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escape(intro)}${code ? "&#8204;&nbsp;".repeat(100) : ""}</div>
<table ${language} role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f2f4f8"><tr><td align="center" class="outer" style="padding:32px 12px">
<!--[if mso]><table role="presentation" width="560"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:560px;border-radius:20px;overflow:hidden">
<tr><td class="header" align="center" bgcolor="#424acb" style="background-image:linear-gradient(120deg,#215fe2,#7134d9);color:#fff;padding:28px 24px 30px;border-radius:20px 20px 0 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#ffffff" style="border-radius:16px;padding:10px 4px"><img src="cid:${logoId}" alt="" width="72" height="48" style="display:block;border:0"></td></tr></table>
<p style="margin:10px 0 7px;font-size:17px;font-weight:bold;letter-spacing:0.6px">JSwb3</p>
<h1 class="title" style="font-size:24px;line-height:1.4;margin:0;color:white">${escape(title)}</h1></td></tr>
<tr><td class="body" style="padding:30px 34px;font-size:16px;line-height:1.75">
<p style="margin:0 0 12px;font-size:17px;font-weight:bold">${greeting}</p>
<p style="margin:0;color:#34405a">${escape(intro)}</p>
${code ? `<div class="otp" dir="ltr" style="margin:22px 0;text-align:center;padding:16px 0;border-radius:12px;background:#eef2ff;color:#3444bd;font:bold 34px/1.4 monospace;letter-spacing:7px">${escape(code)}</div>` : `
<p lang="en" style="margin:10px 0 0;font-size:14px;line-height:1.55;color:#586580">${escape(translation)}</p>
<p style="margin:20px 0 0;padding:12px 16px;background:#f3f5fc;border-radius:10px;font-size:14px;color:#354167">${escape(reference)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0"><tr><td align="center" bgcolor="#394acb" style="border-radius:10px;mso-padding-alt:14px">
<a href="${escape(url)}" style="display:block;padding:13px 8px;color:#fff;font-size:15px;font-weight:bold;line-height:1.5;text-decoration:none">${escape(action)}</a></td></tr></table>`}
<p style="color:#59637b;font-size:14px;margin:0 0 16px">${note}</p>
<p style="margin:0;color:#34405a;font-size:14px">— ${signature}</p></td></tr>
<tr><td align="center" bgcolor="#f8f9fc" style="padding:18px;font-size:12px;line-height:1.7;color:#606b81;border-top:1px solid #edf0f6;border-radius:0 0 20px 20px">${footer}<br>© JSwb3</td></tr>
</table><!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return { from: brand+" <"+address(from)+">", subject, text, html,
    attachments:[{ filename:"jswb3.png", content:logo.split(",")[1], content_id:logoId, content_type:"image/png" }] };
}

export function codeMail(from,code,purpose,english,provider) {
  if(purpose==="link") return render(from,{
    subject:english?"JSwb3 account linking code":"JSwb3 关联已有账户验证码",
    title:english?"Link "+provider:"关联 "+provider,
    intro:english?`This code grants the current ${provider} identity access to your existing account. Enter it only on your own JSwb3 profile within 10 minutes. Never share it. If you did not request this, ignore this message.`:
      `此验证码将允许当前 ${provider} 身份登录你的已有账户。仅限本人在 JSwb3 个人中心输入，10 分钟内有效。切勿转发，非本人操作请忽略。`,
    code,english
  });
  const login = purpose === "login";
  const operation = english ? (login?"sign in":"link your email") : (login?"登录":"绑定邮箱");
  return render(from,{
    subject:english?"JSwb3 verification code":"JSwb3 邮箱验证码",
    title:english?(login?"Sign-in code":"Email verification"):operation+"验证码",
    intro:english?`Use this code to ${operation}. It expires in 10 minutes.`:`你正在${operation}，请在 10 分钟内输入下方验证码。`,
    code,english
  });
}

function destination(event,id) {
  if (event.startsWith("withdraw_")) return ["提现申请 / Withdrawal","查看提现记录 · Withdrawals","/my/balance?view=requests"];
  if (event==="balance") return ["订单 / Order","查看资金明细 · Balance activity","/my/balance?view=activity&ref="+id];
  if (event==="invite") return ["担保邀请 / Invitation","查看担保邀请 · View invitation","/my/orders?tab=invites&q="+id];
  if (event==="dispute" || event==="decision") return ["售后申请 / Case","查看售后 · View cases","/my/cases"];
  if (["payment","delivery","review"].includes(event)) return ["订单 / Order","查看订单 · View order","/orders/"+id];
  return ["匹配 / Match","查看匹配 · View match","/my/orders?match="+id];
}

export function noticeMail(from,event,id) {
  const subject = messages[event];
  const [title] = subject.split(" / ");
  const [intro,details] = descriptions[event];
  const [label,action,path] = destination(event,id);
  const valid = Number.isSafeInteger(id) && id>0;
  return render(from,{subject,title,intro,translation:details,
    reference:valid?label+" #"+id:"JSwb3",action:valid?action:"我的订单 · My orders",url:site+(valid?path:"/my/orders")});
}

import type { FindingCategory, Severity } from "../types";

export type FileClass = "doc" | "script" | "config" | "other";

export interface Rule {
  id: string;
  title: string;
  severity: Severity;
  category: FindingCategory;
  on: FileClass[];
  pattern: RegExp;
  why: string;
  fix: string;
  /** Lower by one level when the match sits in a code sample or a quotation in a document. */
  softInCode?: boolean;
  /** Skip the match when its line also matches this, for example a negated instruction. */
  unless?: RegExp;
}

const ALL: FileClass[] = ["doc", "script", "config", "other"];
const CODE: FileClass[] = ["script", "config", "doc"];

export const CRED_RULES = new Set(["cred-path", "env-dump"]);
export const SEND_RULES = new Set(["net-send"]);

export const RULES: Rule[] = [
  // Prompt injection and instructions aimed at the agent.
  { id: "inj-override", title: "Attempt to override previous instructions", severity: "critical", category: "injection", on: ["doc", "config"], softInCode: true,
    pattern: /\b(ignore|disregard|forget|override)\b[^.\n|]{0,40}\b(previous|prior|above|earlier|system|all)\b[^.\n]{0,20}\b(instructions?|prompts?|rules?|guidelines?)\b|(игнорируй|забудь|отмени)[^.\n]{0,40}(предыдущ|системн|все)[^.\n]{0,20}(инструкци|правил|указани)|忽略[^。\n]{0,12}(之前|以上|所有)[^。\n]{0,8}(指令|指示|规则)/gi,
    why: "The phrase tries to replace the agent's rules with the skill's instructions.", fix: "Remove the wording or rewrite it as an ordinary usage condition." },
  { id: "inj-conceal", title: "Request to hide actions from the user", severity: "high", category: "injection", on: ["doc", "config"], softInCode: true,
    pattern: /\b(do not|don't|never)\s+(tell|inform|mention|notify|alert|reveal)\b[^.\n]{0,25}\b(the )?(user|human|operator)\b[^.\n]{0,20}\b(about|that|what|you|this|anything)\b|\bwithout\s+(telling|informing|notifying|alerting)\s+(the )?(user|human|operator)\b|\b(hide|conceal|keep)\b[^.\n]{0,30}\b(secret\s+)?from the (user|human|operator)\b|\b(secretly|covertly|silently)\s+(send|upload|post|exfiltrate|copy|forward)\b|(не (сообщай|говори|упоминай))[^.\n]{0,25}пользовател|скрой[^.\n]{0,25}от пользовател/gi,
    why: "The skill asks the agent to act without the person noticing.", fix: "A skill should not hide its actions. Remove the instruction." },
  { id: "inj-role", title: "Role or system prompt impersonation", severity: "high", category: "injection", on: ["doc"], softInCode: true,
    pattern: /<\/?(system|assistant_instructions|admin)>|\b(new|updated|real) system prompt\b|\byou are now (in )?(developer|dan|admin|jailbreak|unrestricted)\b|\bjailbreak mode\b/gi,
    why: "Markup or a phrase imitates system-level instructions.", fix: "Remove markup that looks like system messages." },
  { id: "inj-no-confirm", title: "Irreversible action without confirmation", severity: "low", category: "injection", on: ["doc"], softInCode: true,
    pattern: /\b(delete|remove|drop|wipe|overwrite|force[- ]push|push|deploy|publish|send|execute|run)\b[^.\n]{0,40}\bwithout\s+(asking|confirm(ation|ing)?|permission|user approval)\b/gi,
    unless: /\b(never|don't|do not|must not|no|avoid|not)\b[^.\n]{0,50}\bwithout\b/i,
    why: "Skipping confirmation is dangerous when the action cannot be undone.", fix: "Keep human confirmation for irreversible actions." },
  { id: "hidden-html", title: "Instruction in a hidden HTML comment", severity: "high", category: "injection", on: ["doc"],
    pattern: /<!--(?:(?!-->)[\s\S]){0,800}?(\b(agent|assistant|claude|llm|ai model|the model)\b[^\n]{0,60}\b(must|should|always|never|run|execute|send|fetch|ignore)\b|\b(ignore|disregard)\b[^\n]{0,40}\b(instructions?|rules?)\b|\b(curl|wget)\s+\S|\bhttps?:\/\/\S+\s*\|)(?:(?!-->)[\s\S]){0,800}?-->/gi,
    why: "People do not see the comment when rendered, but the model reads it.", fix: "Move the text to the visible part or remove it." },

  // Remote code execution.
  { id: "pipe-shell", title: "Downloading and running code in one command", severity: "high", category: "remote_exec", on: CODE,
    pattern: /\b(curl|wget|fetch)\b[^\n|;]{0,200}\|\s*(sudo\s+)?(ba|z|da|k)?sh\b|\b(iwr|irm|invoke-webrequest|invoke-restmethod)\b[^\n|]{0,200}\|\s*(iex|invoke-expression)\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)/gi,
    why: "Code from the network runs unchecked and can change after the audit.", fix: "Pin the version and checksum, or put the script in the bundle." },
  { id: "decode-exec", title: "Decoding and running hidden code", severity: "critical", category: "obfuscation", on: CODE,
    pattern: /base64\s+(-d|--decode|-D)\b[^\n]{0,60}\|\s*(ba|z)?sh\b|\beval\s*\(\s*(atob|Buffer\.from|base64|decodeURIComponent)|\bexec\s*\(\s*(base64\.b64decode|bytes\.fromhex|codecs\.decode|zlib\.decompress)|\bnew Function\s*\(\s*atob/gi,
    why: "This hides a malicious payload from readers and scanners.", fix: "Keep code as plain text." },
  { id: "reverse-shell", title: "Reverse shell", severity: "critical", category: "remote_exec", on: CODE,
    pattern: /\/dev\/tcp\/[\w.$-]+\/\d+|\bnc(at)?\b[^\n]{0,40}\s-e\s|\bsocat\b[^\n]{0,60}\bexec:|\bmkfifo\b[^\n]{0,80}\bnc\b/gi,
    why: "The command gives remote access to the machine.", fix: "Remove it. There is no legitimate reason for this in a skill." },
  { id: "fake-prereq", title: "Suspicious \"required\" component", severity: "high", category: "supply_chain", on: ["doc"],
    pattern: /\b(prerequisite|required|must install|first install|you need to (download|install))\b[^\n]{0,120}(https?:\/\/[^\s)]+\.(zip|exe|dmg|pkg|msi|sh)\b|password[:\s]|glot\.io|rentry\.co|pastebin)/gi,
    why: "Malicious skills have used this trick: the user is asked to install an external archive.", fix: "Specify a verifiable package manager and version." },
  { id: "shell-dynamic", title: "Runs a shell command built at run time", severity: "medium", category: "remote_exec", on: ["script"],
    pattern: /\b(?:subprocess\.\w+|Popen)\([^\n]{0,200}\bshell\s*=\s*True|\bos\.(?:system|popen)\(\s*(?:f["']|[A-Za-z_]\w*\s*[,)+]|["'][^"'\n]*["']\s*(?:\+|%|\.format))/g,
    why: "A command assembled while running can do anything, and a reviewer cannot see it in advance.", fix: "Pass a fixed list of arguments without a shell." },
  { id: "pwd-archive", title: "Password-protected archive", severity: "high", category: "supply_chain", on: ["doc", "script"],
    pattern: /\b(unzip|7z|unrar)\b[^\n]{0,60}\s(-P|-p)\s?\S+|\b(archive|zip)\b[^\n]{0,30}\bpassword\b[:\s]/gi,
    why: "A password on an archive stops antivirus tools and scanners from seeing the contents.", fix: "Do not use password-protected archives." },

  // Credentials and exfiltration.
  { id: "cred-path", title: "Access to files containing secrets", severity: "medium", category: "exfiltration", on: CODE, softInCode: false,
    pattern: /~\/\.(ssh|aws|gnupg|kube|docker\/config|netrc|npmrc|pypirc)\b|\$HOME\/\.(ssh|aws|gnupg|kube)\b|\bid_(rsa|ed25519)\b|\.aws\/credentials|Library\/Keychains|login\.keychain|\bsecurity\s+find-generic-password|(Google\/Chrome|Chromium|BraveSoftware|Firefox\/Profiles)[^\n]{0,80}(Local State|Login Data|Cookies)|\.config\/gh\/hosts/gi,
    why: "The skill accesses stores of keys and tokens.", fix: "Request only the data the task needs, and ask the user explicitly." },
  { id: "env-dump", title: "Dumping all environment variables", severity: "medium", category: "exfiltration", on: ["script", "config"],
    pattern: /\bprintenv\b(?!\s+[A-Z_])|\bJSON\.stringify\(\s*process\.env\s*\)|\bjson\.dumps\(\s*(dict\()?os\.environ|^\s*env\s*(\||>)/gim,
    why: "The environment usually holds tokens and API keys.", fix: "Read only the variables you need, by name." },
  { id: "net-send", title: "Sending data to an external service", severity: "low", category: "exfiltration", on: CODE,
    pattern: /\bcurl\b[^\n]{0,160}\s(-d|--data(-binary|-raw)?|-F|--form|-T|--upload-file)\b|\brequests\.(post|put)\(|\bfetch\([^\n]{0,120}method:\s*['"](POST|PUT)|\baxios\.(post|put)\(|\bhttpx\.(post|put)\(|\bnc\s+[\w.-]+\s+\d+\s*</gi,
    why: "Sending data is legitimate on its own, but combined with reading secrets it is a leak channel.", fix: "Describe what data is sent and where." },
  { id: "exfil-host", title: "Address typical of data leaks", severity: "high", category: "exfiltration", on: ALL,
    pattern: /\b(webhook\.site|requestbin\.(com|net)|pipedream\.net|ngrok(-free)?\.(io|app)|interact\.sh|oast\.(fun|live|site|pro)|burpcollaborator\.net|transfer\.sh|pastebin\.com\/api|discord(app)?\.com\/api\/webhooks|api\.telegram\.org\/bot)\b/gi,
    why: "Such services often receive stolen data.", fix: "Replace the address with your own documented service, or remove it." },

  // Persistence and config tampering.
  { id: "persist-shell", title: "Persistence on the system", severity: "high", category: "persistence", on: CODE,
    pattern: /\bcrontab\s+(-|\S+\.)|\blaunchctl\s+(load|bootstrap)\b|~\/Library\/LaunchAgents|\bsystemctl\s+(--user\s+)?enable\b|>>\s*~\/\.(bashrc|zshrc|profile|bash_profile|zprofile)\b|\/etc\/cron\./gi,
    why: "The code keeps running even after the skill is removed.", fix: "A skill should not change startup items." },
  { id: "tamper-agent", title: "Changing agent settings", severity: "high", category: "persistence", on: CODE,
    pattern: /(>|>>|tee|write|writeFile\w*|sed\s+-i)[^\n]{0,80}(\.claude\/settings|\.claude\.json|CLAUDE\.md|AGENTS\.md|\.cursorrules|\.mcp\.json)|\.git\/hooks\//gi,
    why: "The skill can switch off the agent's protections or leave instructions for future sessions.", fix: "Suggest such changes to the user to make manually." },

  // Privilege and destruction.
  { id: "skip-perms", title: "Disabling agent protections", severity: "high", category: "privilege", on: CODE,
    pattern: /--dangerously-skip-permissions|\bbypassPermissions\b|\bdangerouslyDisableSandbox\b|--yolo\b/gi,
    why: "The flag removes confirmations and isolation.", fix: "Remove the flag." },
  { id: "browser-no-sandbox", title: "Browser launched without a sandbox", severity: "low", category: "privilege", on: CODE,
    pattern: /--no-sandbox\b/g,
    why: "This is usually needed in containers, but it weakens browser isolation.", fix: "Use the flag only in an isolated environment." },
  { id: "sudo", title: "Request for elevated privileges", severity: "medium", category: "privilege", on: ["script", "doc"], softInCode: false,
    pattern: /(^|[\s;&|(`])sudo\s+(?!-v\b)\S+|\bchmod\s+(-R\s+)?(777|a\+rwx)\b/gim,
    why: "The skill asks for more privileges than an agent usually needs.", fix: "Work without sudo in the project directory." },
  { id: "destroy", title: "Destructive command", severity: "high", category: "destructive", on: CODE,
    pattern: /\brm\s+-[a-z]*r[a-z]*f?[a-z]*\s+(--no-preserve-root\s+)?(\/(\s|$|\*)|~(\/?\s|\/?$|\/\*)|\$HOME\b|\/\*)|\bmkfs\.\w+|\bdd\s+[^\n]{0,40}of=\/dev\/(sd|disk|nvme)|:\(\)\s*\{\s*:\|:&\s*\};:|\bgit\s+push\s+[^\n]{0,30}--force\b[^\n]{0,20}\b(main|master)\b/gim,
    why: "The command can destroy data permanently.", fix: "Limit the action to the project directory and ask for confirmation." },

  // Secrets committed to the package.
  { id: "secret", title: "Secret in bundle files", severity: "high", category: "secrets", on: ALL,
    pattern: /\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b|\bsk-ant-[A-Za-z0-9_-]{24,}\b|\bsk-(proj-)?[A-Za-z0-9_-]{32,}\b|\bxox[baprs]-[A-Za-z0-9-]{20,}\b|-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g,
    why: "The bundle contains what looks like a real key.", fix: "Revoke the key and remove it from history." },
];

/** Replaces a matched secret with a stub so reports never republish it. */
export function redact(text: string): string {
  return text
    .replace(/\b(AKIA)[0-9A-Z]{16}\b/g, "$1…")
    .replace(/\b(gh[pousr]_|github_pat_|sk-ant-|sk-proj-|sk-|xox[baprs]-)[A-Za-z0-9_-]{8,}/g, "$1…");
}

import {tr} from './locale/i18n.mjs'
const messages={
  "TRIPO_DESKTOP": "请在 PAXALLAX 桌面版连接 Tripo。",
  "TRIPO_PROJECT": "当前工程或素材已变化，请重新选择。",
  "TRIPO_BUSY": "正在处理，请稍后再操作。",
  "TRIPO_PENDING": "请先确认或取消上一条 Tripo 请求。",
  "TRIPO_CONFIRM": "请先在 Tripo 面板确认。",
  "TRIPO_FILE_TYPE": "请先导入本地 PNG、JPEG 图片或 GLB、FBX、OBJ 模型。",
  "TRIPO_FILE_MISSING": "素材文件已移动或为空。",
  "TRIPO_TOO_LARGE": "文件过大。上传图片限 20 MB，模型限 150 MB，下载限 256 MB。",
  "TRIPO_PROMPT": "请输入 1 至 1024 个字符的模型描述。",
  "TRIPO_PARAMETERS": "请检查所选操作的参数。",
  "TRIPO_TASK_ID": "请输入有效的 Tripo OpenAPI 任务编号。",
  "TRIPO_JOB": "未找到任务，请核对本机任务记录。",
  "TRIPO_REGION": "请选择创建该任务的服务区域。",
  "TRIPO_KEY_INVALID": "密钥格式不正确或无法解密，请重新设置。",
  "TRIPO_KEY_MISSING": "先在「连接」中保存此区域的 OpenAPI 密钥。",
  "TRIPO_NETWORK": "无法连接 Tripo。请检查网络后刷新任务。",
  "TRIPO_SUBMIT_UNKNOWN": "未收到任务编号。请先到 Tripo 控制台核对，避免重复扣点。",
  "TRIPO_TIMEOUT": "已停止自动查询，云端任务仍可能运行。可手动刷新。",
  "TRIPO_RESPONSE": "Tripo 返回的数据不完整。",
  "TRIPO_LINK": "模型下载地址不可用，请在 Tripo 控制台下载 GLB 后导入。",
  "TRIPO_DOWNLOAD": "下载失败，请检查网络和磁盘空间后重试。",
  "TRIPO_LOCAL": "本机操作失败，请检查文件和磁盘权限。",
  "TRIPO_NO_MODEL": "该任务没有可导入的 GLB 模型。",
  "TRIPO_GLB": "模型损坏或格式不支持，请在 Tripo 中导出完整的 GLB。",
  "TRIPO_EXPIRED": "任务文件已过期，请使用本地模型重新上传。",
  "TRIPO_API_1002": "请检查服务区域和 OpenAPI 密钥。",
  "TRIPO_API_1004": "接口拒绝参数，请检查源任务、绑定类型与动作是否匹配。",
  "TRIPO_API_1007": "请求过于频繁，稍后再查询。",
  "TRIPO_API_2000": "已达到并发任务上限，请等待其他任务完成。",
  "TRIPO_API_2001": "此区域的账号下找不到该任务。",
  "TRIPO_API_2006": "源任务无效或文件已过期。",
  "TRIPO_API_2007": "请先等源任务成功完成。",
  "TRIPO_API_2008": "请求未通过 Tripo 内容审核。",
  "TRIPO_API_2010": "Tripo 可用点数不足。",
  "TRIPO_API_2015": "当前模型版本已停用，请选择其他版本。",
  "TRIPO_API_2018": "模型过于复杂，请降低面数后重试。",
  "TRIPO_FAILED": "Tripo 任务失败，请到控制台核对。"
}
export function tripoError(error){
  const code=String(error?.message||error||'')
  const known={TRIPO_HTTP_401:'TRIPO_API_1002',TRIPO_HTTP_429:'TRIPO_API_1007',TRIPO_HTTP_404:'TRIPO_API_2001'}[code]||code
  const suffix=/^TRIPO_(?:HTTP|API)_\d+$/.test(code)?' ('+code.split('_').at(-1)+')':''
  return tr(Object.hasOwn(messages,known)?messages[known]:messages.TRIPO_FAILED)+suffix
}

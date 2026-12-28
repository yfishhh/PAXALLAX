export const toolbarLimit=8
export const defaultTools=['text','paint','shape','camera','light','model','null','adjust']
export const toolbarKey='paxallax.toolbar.v1'

// Persist stable command IDs only. Project files and key bindings are independent.
export function toolbarItems(raw,commands){
  if(!Array.isArray(raw))return [...defaultTools]
  const valid=[...new Set(raw.filter(id=>typeof id==='string'&&commands.has(id)))]
  return raw.length&&!valid.length?[...defaultTools]:valid.slice(0,toolbarLimit)
}
export function loadTools(commands){
  try{return toolbarItems(JSON.parse(localStorage.getItem(toolbarKey)),commands)}
  catch{return [...defaultTools]}
}
export function moveTool(items,id,to){
  const from=items.indexOf(id)
  if(from<0||to<0||to>=items.length||to===from)return items
  const next=items.slice()
  next.splice(from,1)
  next.splice(to,0,id)
  return next
}

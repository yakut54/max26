// Keyboard helpers of the custom select. Pure functions, so they are tested without a DOM.

// Index of the option that receives focus after a navigation key. Returns -1 for an empty list.
// When nothing is highlighted yet, Down starts from the first option and Up from the last one.
export function moveActive(count:number, active:number, key:string) {
  if(!count) return -1;
  const last=count-1;
  if(active<0) return key==="ArrowUp"?last:0;
  const current=Math.min(active,last);
  switch(key){
    case "ArrowDown": return Math.min(current+1,last);
    case "ArrowUp": return Math.max(current-1,0);
    case "Home": return 0;
    case "End": return last;
    default: return current;
  }
}

// First option whose label starts with the typed text. Letter case does not matter.
export function matchPrefix(labels:readonly string[], typed:string) {
  const prefix=typed.trim().toLocaleLowerCase("ru-RU");
  if(!prefix) return -1;
  return labels.findIndex(label=>label.toLocaleLowerCase("ru-RU").startsWith(prefix));
}

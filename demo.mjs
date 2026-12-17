// Fictional sessions for a preview and documentation screenshots.
const openedAt = Date.now();

export function demoActivity(now, today, timeZone) {
  const at = secondsAgo => new Date(openedAt - secondsAgo * 1000).toISOString();
  const event = (secondsAgo, label, detail, outcome, durationMs, exitCode) =>
    ({at:at(secondsAgo),label,detail,outcome,durationMs,exitCode,phase:"result"});
  const row = (id, name, project, state, action, secondsAgo, events = []) => ({
    id,name,project,lane:"Session",state,action,at:at(secondsAgo),createdAt:at(3600+secondsAgo),
    approvalPending:state==="Approval needed",events,
  });
  const workers = [
    row("demo-docs","Update client documentation","Developer Docs","Approval needed","File edit requested",17),
    row("demo-ci","Validate the desktop build","Sample Desktop App","Open turn","Command finished",24,[
      event(24,"Command finished","Run tests","Completed",15370,0),
      event(41,"Command finished","Check syntax or types","Completed",1280,0),
      event(61,"File change recorded","Patch touched 2 files","Completed",483),
      {at:at(87),label:"Command or tool requested",detail:"Run a shell command",phase:"request"},
      event(112,"Command finished","Build project","Failed",4210,1),
    ]),
    row("demo-dashboard","Check activity filters","Sample Desktop App","Open turn","Browser action requested",38,[
      event(58,"Browser action finished","Open a web page","Completed",740),
    ]),
    row("demo-new","Draft an onboarding checklist","Developer Docs","New session","Created · awaiting first recorded action",45),
    row("demo-review","Review branch changes","Example CLI","Turn finished","Worker turn finished",208,[
      event(221,"Command finished","git diff","Completed",85,0),
    ]),
    row("demo-build","Investigate a build warning","Example CLI","Stale","Command finished",445,[
      event(445,"Command finished","Build project","Completed",3490,0),
    ]),
  ];
  return {checkedAt:new Date(now).toISOString(),today,timeZone,discoveryConnected:true,
    approvalChecked:workers.length,unverifiedCount:0,demo:true,workers};
}

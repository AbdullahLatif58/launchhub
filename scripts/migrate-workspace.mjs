import {createApp,ROOT} from '../server/app.mjs';
import {WorkspaceDatabase} from '../server/workspace/database.mjs';
const app=await createApp();
const db=new WorkspaceDatabase(app.store.directory,ROOT);
try{db.importDrafts(app.store.data.recipes);db.recover(app.store.data.runs);console.log('Workspace migrations applied; saved drafts imported without changing recording history.');}finally{db.close();}

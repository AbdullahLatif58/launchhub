import RunPage from '@/frontend/components/runs/RunPage';
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;return <RunPage key={id} id={id}/>}

import QueuePage from '../../components/pages/QueuePage';
export default async function Page({searchParams}:{searchParams:Promise<{campaignId?:string}>}){const {campaignId}=await searchParams;return <QueuePage campaignId={typeof campaignId==='string'?campaignId:''}/>}

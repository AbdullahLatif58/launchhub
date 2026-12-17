import PlatformsPage from '@/frontend/components/platforms/PlatformsPage';
export default async function Page({searchParams}:{searchParams:Promise<{platformId?:string}>}){
  const {platformId}=await searchParams;
  return <PlatformsPage preselectedPlatformId={typeof platformId==='string'?platformId:''}/>;
}

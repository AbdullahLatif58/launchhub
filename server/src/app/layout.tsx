import './globals.css';
import WorkspaceProvider from '@/frontend/components/shared/WorkspaceProvider';
import Shell from '@/frontend/components/shared/Shell';
export const metadata={title:{default:'LaunchHub | Product submissions',template:'%s | LaunchHub'},description:'Submit your product using saved browser recordings.',icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:{children:import('react').ReactNode}){return <html lang="en"><body><WorkspaceProvider><Shell>{children}</Shell></WorkspaceProvider></body></html>}

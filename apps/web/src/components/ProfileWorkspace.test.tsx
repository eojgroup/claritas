// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {fetchAccountConnections,updateAccountConnection,type AuthUser} from '../lib/api';
import ProfileWorkspace from './ProfileWorkspace';
vi.mock('../lib/api',()=>({fetchAccountConnections:vi.fn(),beginAccountConnection:vi.fn(),updateAccountConnection:vi.fn()}));
afterEach(cleanup);
beforeEach(()=>vi.resetAllMocks());
const props={user:{id:5,email:'reader@example.test',display_name:'Reader',avatar_url:null,roles:[],billing:{paywall_enabled:true,has_access:false,reason:'no_subscription',checkout_url:null,portal_url:null,subscription:null}} as AuthUser,providers:[{id:'google',enabled:true},{id:'apple',enabled:true}] as const,onSignOut:vi.fn(),signingOut:false,onRefresh:vi.fn(),refreshing:false,onPolicies:vi.fn()};
const renderProfile=()=>render(<ProfileWorkspace {...props} providers={[...props.providers]}><div>Briefing settings preserved</div></ProfileWorkspace>);
it('distinguishes configured providers from actual sign-ins and protects the last method',async()=>{
 vi.mocked(fetchAccountConnections).mockResolvedValue({identities:[{id:7,provider:'google',email:'reader@example.test',name:null,created_at:'2026-12-01'}],reviews:[]});
 renderProfile();
 await screen.findByText('Not connected to this account');
 expect(screen.getByRole('button',{name:'Connect'})).toBeTruthy();
 expect((screen.getByRole('button',{name:'Disconnect Google'}) as HTMLButtonElement).disabled).toBe(true);
 expect(screen.getByRole('button',{name:'Sign out / switch account'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Briefing & preferences'}));
 expect(screen.getByText('Briefing settings preserved')).toBeTruthy();
});
it('requires explicit confirmation before linking a newly verified Apple account',async()=>{
 vi.mocked(fetchAccountConnections).mockResolvedValue({identities:[],reviews:[{id:'proof',provider:'apple',email:'private@privaterelay.appleid.com',can_connect:true,retires_empty_account:true,message:'Your current subscription and settings stay in place.'}]});
 vi.mocked(updateAccountConnection).mockResolvedValue();renderProfile();
 await screen.findByRole('heading',{name:'Connect Apple?'});
 expect(updateAccountConnection).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Confirm connection'}));
 await waitFor(()=>expect(updateAccountConnection).toHaveBeenCalledWith('proof','confirm'));
 await screen.findByText(/Sign-in connected/);
});
it('shows protected established accounts without offering a consolidation action',async()=>{
 vi.mocked(fetchAccountConnections).mockResolvedValue({identities:[],reviews:[{id:'protected',provider:'apple',email:null,can_connect:false,retires_empty_account:false,message:'Switch to the established account first.'}]});
 renderProfile();await screen.findByText('Switch to the established account first.');
 expect(screen.queryByRole('button',{name:'Confirm connection'})).toBeNull();
});

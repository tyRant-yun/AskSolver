// CPU FP32 readback of a frozen strategy. No training code, GPU or regret table.
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdint>
#include <vector>
#include <cstring>
using namespace std;
using U=uint64_t;
using V=vector<float>;
using F=const float*;
#define API extern "C" __declspec(dllexport)
struct Sum {
    float n=0,err=0;
    void add(float x){float v=x-err,t=n+v;err=(t-n)-v;n=t;}
};
struct Hand {int i,a,b,same;unsigned rank;};
struct Mass {
    float card[52]={};Sum sum;
    void add(const Hand& h,float w){card[h.a]+=w;card[h.b]+=w;sum.add(w);}
    float live(const Hand& h)const{return max(0.f,sum.n-card[h.a]-card[h.b]);}
};
struct Board { vector<Hand> h[2]; vector<int> slot[2]; };
struct Node {int kind,ord,pay,k,start,offset;};
struct Game {
    int first,n,width[2]={671,451};
    const Node* nodes;
    const int *kids;
    F top,bank;
    int cut;
    const U* masks[2];
    Board boards[49];
    vector<int> loc;
    bool ok=true;
    void setup(const U* dead,const unsigned* ranks,const int* pairs){
        for(int s:{0,1}){
            int h=width[s],v=width[1-s];
            auto other=masks[1-s];
            for(int i=0;i<h;i++){
                U m=masks[s][i];
                int same=int(find(other,other+v,m)-other);
                for(int o=0;o<=48;o++){
                    auto& q=boards[o];
                    auto& z=q.h[s];
                    q.slot[s].push_back((m&dead[o])?-1:int(z.size()));
                    if(!(m&dead[o])){
                        unsigned r=o?ranks[(s?671*1176:0)+pairs[o-1]*h+i]:0;
                        z.push_back({i,countr_zero(m),63-countl_zero(m),same==v?-1:same,r});
                    }
                }
            }
            for(auto& q:boards)sort(q.h[s].begin(),q.h[s].end(),[](auto a,auto b){return a.rank<b.rank;});
        }
        loc.resize(n);
        int pos=0;
        for(int pass:{1,0}){
            for(int i=first;i<n;i++){
                auto r=nodes[i];
                if(r.kind<0||int(r.ord>0)!=pass)continue;
                loc[i]=pos;
                pos+=r.k*int(boards[r.ord].h[r.kind].size());
            }
            if(pass && cut && pos!=cut)ok=false;
        }
        if(pos!=size)ok=false;
    }
    int size;
    // Return one action-major policy matrix. Blocked rows have no mass.
    V policy(int i){
        auto r=nodes[i];int s=r.kind,h=width[s];
        bool flop=i<first;
        int pitch=flop?h:int(boards[r.ord].h[s].size());
        V out(h*r.k);
        for(int j=0;j<h;j++){
            int slot=flop?j:boards[r.ord].slot[s][j];
            if(slot<0)continue;
            float z=0;
            for(int a=0;a<r.k;a++){
                int u=(flop?r.offset:loc[i])+a*pitch+slot;
                float x=flop?top[u]:(u<cut?float(reinterpret_cast<const _Float16*>(bank)[u]):bank[u-cut/2]);
                if(!isfinite(x)||x<0)ok=false;
                z+=x;out[a*h+j]=x;
            }
            if(!(z>0 && isfinite(z))){ok=false;continue;}
            for(int a=0;a<r.k;a++)out[a*h+j]/=z;
        }
        return out;
    }
    // Strictly weaker and stronger ranges, with card removal and ties excluded.
    V payoff(int s,int ord,F reach,float pay,bool fold){
        int h=width[s];
        V out(h);
        auto& a=boards[ord].h[s];auto& b=boards[ord].h[1-s];
        Mass less,more;
        if(fold){
            for(auto x:b)less.add(x,reach[x.i]);
            for(auto x:a)out[x.i]=pay*(less.sum.n-less.card[x.a]-less.card[x.b]+(x.same<0?0:reach[x.same]));
        }else{
            auto j=b.begin();
            for(auto x:a){
                while(j!=b.end() && j->rank<x.rank){less.add(*j,reach[j->i]);++j;}
                out[x.i]=less.live(x);
            }
            auto k=b.rbegin();
            for(auto i=a.rbegin();i!=a.rend();++i){
                while(k!=b.rend() && k->rank>i->rank){more.add(*k,reach[k->i]);++k;}
                out[i->i]=pay*(out[i->i]-more.live(*i));
            }
        }
        return out;
    }
    V visit(int i,int s,F opp,float* actions=nullptr){
        auto r=nodes[i];
        if(r.kind==-1)return payoff(s,r.ord,opp,float(s==r.offset?-r.pay:r.pay),true);
        if(r.kind==-2)return payoff(s,r.ord,opp,float(r.pay),false);
        if(r.kind==-3 && i<first)return visit(kids[r.start],s,opp);
        const int h=width[s],v=width[1-s];
        bool chance=r.kind==-3,own=r.kind==s;
        V out(h),mix,child;
        if(!chance)mix=policy(i);
        if(!chance&&!own)child.resize(v);
        vector<Sum> sums(chance?h:0);
        for(int a=0;a<r.k;a++){
            if(!child.empty())for(int j=0;j<v;j++)child[j]=opp[j]*mix[a*v+j];
            auto sub=visit(kids[r.start+a],s,child.empty()?opp:child.data());
            for(int j=0;j<h;j++){
                if(chance)sums[j].add(sub[j]);
                else out[j]+=own?mix[a*h+j]*sub[j]:sub[j];
                if(actions && own)actions[a*h+j]+=sub[j];
            }
        }
        if(chance)for(int j=0;j<h;j++)out[j]=sums[j].n/44.f;
        return out;
    }
    void query(int i,int s,const int* route,int count,U dead,F left,F right,float* dst){
        V weights[2]={V(left,left+width[0]),V(right,right+width[1])};
        for(int j=0;j<count;j++){
            int id=route[j*2],a=route[j*2+1],actor=nodes[id].kind;
            auto p=policy(id);
            for(int k=0;k<width[actor];k++)weights[actor][k]*=p[a*width[actor]+k];
        }
        for(int k:{0,1})for(int j=0;j<width[k];j++)if(masks[k][j]&dead)weights[k][j]=0;
        auto r=nodes[i];int h=width[s],v=width[1-s],k=r.kind==s?r.k:0;
        F opp=weights[1-s].data();
        auto ev=visit(i,s,opp,dst+5*h);
        vector<Sum> eq(h);
        for(int o=r.ord?r.ord:1;o<=(r.ord?r.ord:48);o++){
            auto val=payoff(s,o,opp,1.f,false);
            for(int j=0;j<h;j++)eq[j].add(val[j]);
        }
        V p=k?policy(i):V{};
        for(int j=0;j<h;j++){
            Sum m,b;
            U mask=masks[s][j]|dead;
            if(!(masks[s][j]&dead))for(int l=0;l<v;l++)if(!(masks[1-s][l]&mask)){
                m.add(opp[l]);b.add((s?left:right)[l]);
            }
            dst[j]=weights[s][j];
            dst[h+j]=m.n;
            dst[2*h+j]=(s?right:left)[j]*b.n;
            dst[3*h+j]+=ev[j];
            dst[4*h+j]+=eq[j].n/(r.ord?1.f:44.f);
            for(int a=0;a<k;a++)dst[(5+k+a)*h+j]=p[a*h+j];
        }
    }
};
API int read_node(int first,int n,const Node* nodes,const int* kids,F top,F bank,int size,int cut,
                  const U* masks,const U* dead,const unsigned* ranks,const int* pairs,
                  int id,const int* route,int count,U exclude,F weights,float* dst0,float* dst1){
    Game g{};
    g.first=first;g.n=n;g.nodes=nodes;g.kids=kids;g.top=top;g.bank=bank;g.size=size;g.cut=cut;
    g.masks[0]=masks;g.masks[1]=masks+671;
    g.setup(dead,ranks,pairs);
    if(!g.ok)return 1;
    for(int s:{0,1})g.query(id,s,route,count,exclude,weights,weights+671,s?dst1:dst0);
    return g.ok?0:2;
}
API void finish(int h,int k,int flop,int invested,float* dst){
    float denom=flop?45.f:1.f;
    for(int j=0;j<h;j++){
        float m=dst[h+j];
        if(m<=0)continue;
        dst[4*h+j]=clamp(.5f+.5f*dst[4*h+j]/denom/m,0.f,1.f);
        for(int a=-1;a<k;a++){
            int z=(a<0?3:5+a)*h+j;
            dst[z]=(dst[z]/denom/m+1000.f+invested)*.01f;
        }
    }
}
API int convert(int n,F raw,_Float16* out){
    for(int i=0;i<n;i++){
        out[i]=_Float16(raw[i]);
        if(!(raw[i]>=0 && isfinite(float(out[i]))))return 1;
    }
    return 0;
}

API int scan(int n,const int* rows,F a,const _Float16* b,const _Float16* c,
             U* hist,float* peak,U* totals){
    for(int r=0;r<n;r++){
        int start=rows[3*r],h=rows[3*r+1],k=rows[3*r+2];
        for(int j=0;j<h;j++){
            float sums[3]={},best[3]={-1,-1,-1};int choice[3]={};
            for(int i=0;i<k;i++){
                int z=start+i*h+j;
                sums[0]+=a[z];sums[1]+=float(b[z]);sums[2]+=float(c[z]);
            }
            if(!(sums[0]>0 && sums[1]>0 && sums[2]>0))return 1;
            for(int i=0;i<k;i++){
                int z=start+i*h+j;
                float p[]={a[z]/sums[0],float(b[z])/sums[1],float(c[z])/sums[2]};
                for(int t=0;t<3;t++){
                    if(!isfinite(p[t])||p[t]<0)return 2;
                    if(p[t]>best[t]){best[t]=p[t];choice[t]=i;}
                }
                for(int q=0;q<3;q++){
                    int x=q==2?1:0,y=q==0?1:2;
                    float d=abs(p[x]-p[y]);
                    for(int m=0;m<=int(p[0]>0 && p[0]<.01f);m++){
                        int t=q*2+m;
                        hist[t*30001+min(30000,int(d*1000000))]++;
                        peak[t]=max(peak[t],d);
                        totals[t*6]++;totals[t*6+1]+=d>.001f;totals[t*6+2]+=d>.01f;
                        totals[t*6+3]+=p[x]>0 && p[y]==0;
                    }
                }
            }
            for(int q=0;q<3;q++){
                totals[q*12+4]++;
                totals[q*12+5]+=choice[q==2?1:0]!=choice[q==0?1:2];
            }
        }
    }
    return 0;
}

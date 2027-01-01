"""Use two sessions with private temporary fixtures and no access to public tables."""
from uuid import uuid4
import psycopg
from server.recovery import collection

owner=uuid4()
with psycopg.connect() as src, psycopg.connect() as dest:
    for conn in (src,dest):
        conn.execute('SET search_path=pg_temp')
        conn.execute('CREATE TEMP TABLE accounts(id uuid,active boolean,delete_at timestamptz,flights bigint)')
        conn.execute('''CREATE TEMP TABLE flights(owner uuid, id text, created_at timestamptz, name text,
            stats jsonb, samples jsonb, note text,revision bigint,project text,PRIMARY KEY(owner,id))''')
        conn.execute('INSERT INTO accounts VALUES (%s,true,NULL,0)',(owner,))
    for conn,key,project in [(src,'1','Test'),(src,'2','Test'),(src,'3','Other'),(dest,'3','Keep')]:
        conn.execute("INSERT INTO flights VALUES (%s,%s,now(),'log','{}','[[1]]','note',1,%s)",(owner,key,project))
    src.commit()
    dest.commit()
    def rows():
        return dest.execute('SELECT id,project FROM flights ORDER BY id').fetchall()
    assert collection(src,dest,owner,'Test',False)==2
    assert rows()==[('3','Keep')]
    src.commit()
    assert collection(src,dest,owner,'Test',True)==2
    src.commit()
    assert rows()==[('1','Test'),('2','Test'),('3','Keep')]
    try:
        collection(src,dest,owner,'Test',True)
    except ValueError as error:
        assert 'совпадения' in str(error)
    else:
        raise AssertionError('Duplicate restoration accepted')
    assert rows()==[('1','Test'),('2','Test'),('3','Keep')]
    assert dest.execute('SELECT flights FROM accounts').fetchone()==(1,)
print('OK · one project only, dry run, apply and conflict')
